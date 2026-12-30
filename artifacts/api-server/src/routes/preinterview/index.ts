import { createHash, randomBytes } from "node:crypto";
import { extname } from "node:path";
import { Router, type IRouter } from "express";
import multer, { MulterError } from "multer";
import {
  and,
  asc,
  count,
  desc,
  eq,
  isNotNull,
  notInArray,
  type SQL,
} from "drizzle-orm";
import {
  AdvanceAssessmentSessionResponse,
  AdvanceAssessmentSessionBody,
  AdvanceAssessmentSessionParams,
  BulkAssessmentInvitationResult,
  BeginAssessmentQuestionnaireParams,
  BeginAssessmentQuestionnaireResponse,
  GetAdminAssessmentChatMessagesParams,
  GetAdminAssessmentChatMessagesResponse,
  GetCandidateChatMessagesQueryParams,
  GetCandidateChatMessagesResponse,
  SendCandidateDocumentsParams,
  SendCandidateDocumentsResponse,
  GetAdminAssessmentQuestionsResponse,
  GetAssessmentInvitationSettingsResponse,
  GetAssessmentConfigResponse,
  GetAssessmentOverviewResponse,
  GetAssessmentSessionResponse,
  GetAssessmentSubmissionResponse,
  GetAssessmentSessionParams,
  GetAssessmentSubmissionParams,
  ListAssessmentSubmissionsResponse,
  SaveAdminAssessmentQuestionsResponse,
  SaveAdminAssessmentQuestionsBody,
  SaveAssessmentInvitationSettingsBody,
  SaveAssessmentInvitationSettingsResponse,
  SendBulkAssessmentInvitationsBody,
  SendBulkAssessmentInvitationsResponse,
  SaveAssessmentAnswerResponse,
  SaveAssessmentAnswerBody,
  SaveAssessmentAnswerParams,
  SendAdminAssessmentChatMessageBody,
  SendAdminAssessmentChatMessageParams,
  SendAdminAssessmentChatMessageResponse,
  SendCandidateChatMessageBody,
  SendCandidateChatMessageQueryParams,
  SendCandidateChatMessageResponse,
  UpdateAdminAssessmentChatAccessBody,
  UpdateAdminAssessmentChatAccessParams,
  UpdateAdminAssessmentChatAccessResponse,
  SendAssessmentInvitationBody,
  SendAssessmentInvitationResponse,
  StartAssessmentSessionResponse,
  StartAssessmentSessionBody,
} from "@workspace/api-zod";
import {
  assessmentMessagesTable,
  assessmentAnswersTable,
  assessmentQuestionsTable,
  assessmentInvitationSettingsTable,
  assessmentSessionsTable,
  db,
} from "@workspace/db";
import type {
  AssessmentMessageSender,
  CandidateDocumentsEmailStatus,
  AssessmentRole,
  QuestionSnapshot,
} from "@workspace/db";
import { requireAssessmentAdmin } from "./adminAuth";
import { DEFAULT_INVITATION_MESSAGE_TEMPLATE, DEFAULT_QUESTIONS } from "./defaults";
import {
  sendCandidateDocumentsEmail,
  sendCandidateInvitationEmail,
  sendSubmissionNotification,
  type CandidateDocumentAttachment,
  type CandidateDocumentCategory,
} from "./email";

const router: IRouter = Router();
const adminRouter: IRouter = Router();
const candidateDocumentsUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 4, fields: 0 },
}).fields([
  { name: "recommendation", maxCount: 1 },
  { name: "criminalRecord", maxCount: 1 },
  { name: "additional", maxCount: 2 },
]);

const documentCategoryLabels: Record<CandidateDocumentCategory, string> = {
  recommendation: "Carta de recomendación",
  criminalRecord: "Certificado de antecedentes",
  additional: "Archivo adicional",
};

function parseCandidateDocuments(req: Parameters<typeof candidateDocumentsUpload>[0], res: Parameters<typeof candidateDocumentsUpload>[1], next: Parameters<typeof candidateDocumentsUpload>[2]): void {
  candidateDocumentsUpload(req, res, (error) => {
    if (!error) {
      next();
      return;
    }
    if (error instanceof MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" || error.code === "LIMIT_FILE_COUNT" ? 413 : 400;
      res.status(status).json({
        error: status === 413
          ? "Cada archivo puede pesar hasta 10 MB y se permiten hasta cuatro archivos."
          : "No pudimos leer los archivos seleccionados.",
      });
      return;
    }
    next(error);
  });
}

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function detectCandidateDocumentContentType(file: Express.Multer.File): string | null {
  const extension = extname(file.originalname).toLowerCase();
  if (extension === ".pdf") {
    return file.buffer.subarray(0, 5).toString("ascii") === "%PDF-" ? "application/pdf" : null;
  }
  if ([".jpg", ".jpeg"].includes(extension)) {
    return file.buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
      ? "image/jpeg"
      : null;
  }
  if (extension === ".png") {
    return file.buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ) ? "image/png" : null;
  }
  return null;
}

function validRole(value: string): value is AssessmentRole {
  return value === "worker" || value === "shift_manager";
}

async function ensureDefaultQuestions(role: AssessmentRole): Promise<void> {
  const existing = await db
    .select({ id: assessmentQuestionsTable.id })
    .from(assessmentQuestionsTable)
    .where(eq(assessmentQuestionsTable.role, role))
    .limit(1);
  if (existing.length) return;

  const defaults = DEFAULT_QUESTIONS.filter((question) => question.role === role);
  await db
    .insert(assessmentQuestionsTable)
    .values(defaults)
    .onConflictDoNothing();
}

function sessionDeadline(
  question: QuestionSnapshot | undefined,
  startedAt: Date,
): Date | null {
  return question
    ? new Date(startedAt.getTime() + question.timeLimitSeconds * 1000)
    : null;
}

async function updateSession(
  token: string,
  pendingAnswer?: { questionId: string; answer: string },
): Promise<{ session: typeof assessmentSessionsTable.$inferSelect | null; conflict: boolean }> {
  const hash = tokenHash(token);
  const now = new Date();
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(assessmentSessionsTable)
      .where(eq(assessmentSessionsTable.tokenHash, hash))
      .for("update");

    if (!session) return { session: null, conflict: false };
    if (session.documentsRequired && (!session.questionnaireStarted || session.documentsEmailStatus !== "sent")) {
      return { session, conflict: true };
    }
    if (session.status === "completed") {
      return { session, conflict: Boolean(pendingAnswer) };
    }

    let questionIndex = session.currentQuestionIndex;
    let questionStartedAt = session.currentQuestionStartedAt;
    const questions = session.questionSnapshot;
    const firstQuestion = questions[questionIndex];

    if (pendingAnswer && firstQuestion?.id !== pendingAnswer.questionId) {
      return { session, conflict: true };
    }

    if (pendingAnswer && firstQuestion) {
      const elapsed = Math.max(0, Math.floor((now.getTime() - questionStartedAt.getTime()) / 1000));
      await tx
        .insert(assessmentAnswersTable)
        .values({
          sessionId: session.id,
          questionId: firstQuestion.id,
          questionIndex,
          titleSnapshot: firstQuestion.title,
          promptSnapshot: firstQuestion.prompt,
          answer: pendingAnswer.answer,
          timeSpentSeconds: Math.min(firstQuestion.timeLimitSeconds, elapsed),
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [assessmentAnswersTable.sessionId, assessmentAnswersTable.questionId],
          set: {
            answer: pendingAnswer.answer,
            timeSpentSeconds: Math.min(firstQuestion.timeLimitSeconds, elapsed),
            updatedAt: now,
          },
        });
    }

    while (questionIndex < questions.length) {
      const question = questions[questionIndex];
      const deadline = sessionDeadline(question, questionStartedAt);
      if (!deadline || now.getTime() < deadline.getTime()) break;

      await tx
        .insert(assessmentAnswersTable)
        .values({
          sessionId: session.id,
          questionId: question.id,
          questionIndex,
          titleSnapshot: question.title,
          promptSnapshot: question.prompt,
          answer: "",
          timeSpentSeconds: question.timeLimitSeconds,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: [assessmentAnswersTable.sessionId, assessmentAnswersTable.questionId],
          set: {
            timeSpentSeconds: question.timeLimitSeconds,
            updatedAt: now,
          },
        });

      questionIndex += 1;
      questionStartedAt = deadline;
    }

    const completed = questionIndex >= questions.length;
    const [updated] = await tx
      .update(assessmentSessionsTable)
      .set({
        currentQuestionIndex: questionIndex,
        currentQuestionStartedAt: questionStartedAt,
        status: completed ? "completed" : "in_progress",
        completedAt: completed ? now : null,
        updatedAt: now,
      })
      .where(eq(assessmentSessionsTable.id, session.id))
      .returning();

    return { session: updated, conflict: false };
  });
}

async function stateForSession(session: typeof assessmentSessionsTable.$inferSelect, token: string) {
  const question = session.questionSnapshot[session.currentQuestionIndex] ?? null;
  const [savedAnswer] = question
    ? await db
        .select({ answer: assessmentAnswersTable.answer })
        .from(assessmentAnswersTable)
        .where(
          and(
            eq(assessmentAnswersTable.sessionId, session.id),
            eq(assessmentAnswersTable.questionId, question.id),
          ),
        )
        .limit(1)
    : [];
  const deadlineAt = question
    ? sessionDeadline(question, session.currentQuestionStartedAt)?.toISOString() ?? null
    : null;

  return {
    token,
    role: session.role,
    status: session.status as "in_progress" | "completed",
    currentQuestionIndex: session.currentQuestionIndex,
    totalQuestions: session.questionSnapshot.length,
    question: question
      ? { ...question, position: session.currentQuestionIndex + 1 }
      : null,
    answer: savedAnswer?.answer ?? "",
    deadlineAt,
    serverNow: new Date().toISOString(),
  };
}

async function listChatMessages(sessionId: string) {
  const messages = await db
    .select()
    .from(assessmentMessagesTable)
    .where(eq(assessmentMessagesTable.sessionId, sessionId))
    .orderBy(asc(assessmentMessagesTable.createdAt));
  return messages.map((item) => ({
    id: item.id,
    sender: item.sender,
    message: item.message,
    createdAt: item.createdAt.toISOString(),
  }));
}

async function saveChatMessage(where: SQL, sender: AssessmentMessageSender, content: string) {
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(assessmentSessionsTable)
      .where(where)
      .for("update")
      .limit(1);
    if (!session) return { status: "not_found" as const };
    if (session.status !== "completed") return { status: "not_completed" as const };
    if (!session.chatEnabled) return { status: "disabled" as const };
    const [message] = await tx
      .insert(assessmentMessagesTable)
      .values({
        sessionId: session.id,
        sender,
        message: content,
      })
      .returning();
    return { status: "sent" as const, message };
  });
}

async function updateAndNotify(
  token: string,
  pendingAnswer?: { questionId: string; answer: string },
): Promise<{ state: Awaited<ReturnType<typeof stateForSession>> | null; conflict: boolean }> {
  const result = await updateSession(token, pendingAnswer);
  if (!result.session) return { state: null, conflict: result.conflict };
  if (result.session.documentsRequired && (!result.session.questionnaireStarted || result.session.documentsEmailStatus !== "sent")) {
    return { state: null, conflict: true };
  }
  if (result.session.status === "completed") {
    await sendSubmissionNotification(result.session.id);
  }
  return {
    state: await stateForSession(result.session, token),
    conflict: result.conflict,
  };
}

async function advanceSession(
  token: string,
  pendingAnswer: { questionId: string; answer: string },
): Promise<{ session: typeof assessmentSessionsTable.$inferSelect | null; conflict: boolean }> {
  const hash = tokenHash(token);
  const now = new Date();
  return db.transaction(async (tx) => {
    const [session] = await tx
      .select()
      .from(assessmentSessionsTable)
      .where(eq(assessmentSessionsTable.tokenHash, hash))
      .for("update");

    if (!session) return { session: null, conflict: false };
    if (session.documentsRequired && (!session.questionnaireStarted || session.documentsEmailStatus !== "sent")) {
      return { session, conflict: true };
    }
    if (session.status === "completed") return { session, conflict: true };

    const questionIndex = session.currentQuestionIndex;
    const question = session.questionSnapshot[questionIndex];
    if (!question || question.id !== pendingAnswer.questionId) {
      return { session, conflict: true };
    }

    const elapsed = Math.max(
      0,
      Math.min(
        question.timeLimitSeconds,
        Math.floor((now.getTime() - session.currentQuestionStartedAt.getTime()) / 1000),
      ),
    );
    await tx
      .insert(assessmentAnswersTable)
      .values({
        sessionId: session.id,
        questionId: question.id,
        questionIndex,
        titleSnapshot: question.title,
        promptSnapshot: question.prompt,
        answer: pendingAnswer.answer,
        timeSpentSeconds: elapsed,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [assessmentAnswersTable.sessionId, assessmentAnswersTable.questionId],
        set: {
          answer: pendingAnswer.answer,
          timeSpentSeconds: elapsed,
          updatedAt: now,
        },
      });

    const nextQuestionIndex = questionIndex + 1;
    const completed = nextQuestionIndex >= session.questionSnapshot.length;
    const [updated] = await tx
      .update(assessmentSessionsTable)
      .set({
        currentQuestionIndex: nextQuestionIndex,
        currentQuestionStartedAt: now,
        status: completed ? "completed" : "in_progress",
        completedAt: completed ? now : null,
        updatedAt: now,
      })
      .where(eq(assessmentSessionsTable.id, session.id))
      .returning();

    return { session: updated, conflict: false };
  });
}

async function advanceAndNotify(
  token: string,
  pendingAnswer: { questionId: string; answer: string },
): Promise<{ state: Awaited<ReturnType<typeof stateForSession>> | null; conflict: boolean }> {
  const result = await advanceSession(token, pendingAnswer);
  if (!result.session) return { state: null, conflict: result.conflict };
  if (result.session.status === "completed") {
    await sendSubmissionNotification(result.session.id);
  }
  return {
    state: await stateForSession(result.session, token),
    conflict: result.conflict,
  };
}

async function listQuestions() {
  await Promise.all([
    ensureDefaultQuestions("worker"),
    ensureDefaultQuestions("shift_manager"),
  ]);
  return db
    .select()
    .from(assessmentQuestionsTable)
    .orderBy(asc(assessmentQuestionsTable.role), asc(assessmentQuestionsTable.position));
}

router.get("/preinterview/config", async (_req, res): Promise<void> => {
  const questions = await listQuestions();
  const roles = (["worker", "shift_manager"] as const).map((role) => {
    const roleQuestions = questions.filter((question) => question.role === role && question.active);
    return {
      id: role,
      label: role === "shift_manager" ? "Encargado/a de turno" : "Trabajador/a de lavado",
      estimatedMinutes: Math.ceil(
        roleQuestions.reduce((total, question) => total + question.timeLimitSeconds, 0) / 60,
      ),
    };
  });

  res.json(GetAssessmentConfigResponse.parse({
    title: "Evaluación preentrevista · Ecoclean Car",
    intro:
      "Responde con tus propias palabras y sin usar inteligencia artificial ni ayuda externa. Cada respuesta se guarda automáticamente y, al terminar el tiempo, el formulario avanza a la siguiente pregunta.",
    roles,
  }));
});

router.post("/preinterview/sessions", async (req, res): Promise<void> => {
  const parsed = StartAssessmentSessionBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  if (!parsed.data.consent) {
    res.status(400).json({ error: "Se requiere aceptar el uso de estos datos para postular." });
    return;
  }
  if (!parsed.data.documentsConsent) {
    res.status(400).json({ error: "Se requiere autorizar el envío por correo de la carta de recomendación y el certificado de antecedentes." });
    return;
  }
  if (!parsed.data.phone.trim()) {
    res.status(400).json({ error: "Ingresa tu teléfono para continuar." });
    return;
  }
  if (!parsed.data.availability.trim()) {
    res.status(400).json({ error: "Indica tu disponibilidad para continuar." });
    return;
  }
  if (!parsed.data.salaryExpectation.trim()) {
    res.status(400).json({ error: "Indica tu pretensión de renta líquida mensual." });
    return;
  }

  const role = parsed.data.role;
  if (!validRole(role)) {
    res.status(400).json({ error: "El cargo indicado no es válido." });
    return;
  }

  await ensureDefaultQuestions(role);
  const questions = await db
    .select()
    .from(assessmentQuestionsTable)
    .where(and(eq(assessmentQuestionsTable.role, role), eq(assessmentQuestionsTable.active, true)))
    .orderBy(asc(assessmentQuestionsTable.position));
  if (!questions.length) {
    res.status(422).json({ error: "Este cargo aún no tiene preguntas activas." });
    return;
  }

  const token = randomBytes(32).toString("base64url");
  const chatAccessToken = randomBytes(32).toString("base64url");
  const snapshots: QuestionSnapshot[] = questions.map((question, index) => ({
    id: question.id,
    title: question.title,
    prompt: question.prompt,
    timeLimitSeconds: question.timeLimitSeconds,
    position: index + 1,
  }));
  const [session] = await db
    .insert(assessmentSessionsTable)
    .values({
      tokenHash: tokenHash(token),
      chatAccessTokenHash: tokenHash(chatAccessToken),
      role,
      fullName: parsed.data.fullName.trim(),
      email: parsed.data.email.trim().toLowerCase(),
      phone: parsed.data.phone.trim(),
      availability: parsed.data.availability.trim(),
      salaryExpectation: parsed.data.salaryExpectation?.trim() || null,
      consent: parsed.data.consent,
      documentsConsent: parsed.data.documentsConsent,
      documentsRequired: true,
      questionSnapshot: snapshots,
      currentQuestionStartedAt: new Date(),
    })
    .returning();

  const state = await stateForSession(session, token);
  res.status(201).json(StartAssessmentSessionResponse.parse({
    session: state,
    chatAccessToken,
  }));
});

router.post(
  "/preinterview/sessions/:token/documents",
  async (req, res, next): Promise<void> => {
    const parsed = SendCandidateDocumentsParams.safeParse(req.params);
    if (!parsed.success) {
      res.status(400).json({ error: "El enlace de postulación no es válido." });
      return;
    }
    const [session] = await db
      .select()
      .from(assessmentSessionsTable)
      .where(eq(assessmentSessionsTable.tokenHash, tokenHash(parsed.data.token)))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "No se encontró la postulación." });
      return;
    }
    if (
      session.status !== "in_progress" ||
      session.currentQuestionIndex !== 0 ||
      session.questionnaireStarted
    ) {
      res.status(409).json({ error: "Los documentos solo se pueden enviar antes de comenzar las preguntas." });
      return;
    }
    if (!session.documentsConsent) {
      res.status(403).json({ error: "La persona postulante no autorizó enviar documentos por correo." });
      return;
    }
    if (session.documentsEmailStatus !== "not_sent") {
      res.status(409).json({ error: "Ya se intentó enviar documentos para esta postulación." });
      return;
    }
    res.locals.candidateSession = session;
    next();
  },
  parseCandidateDocuments,
  async (req, res): Promise<void> => {
    const session = res.locals.candidateSession as typeof assessmentSessionsTable.$inferSelect;
    const uploaded = (req.files ?? {}) as Record<string, Express.Multer.File[] | undefined>;
    const categorizedFiles = (Object.keys(documentCategoryLabels) as CandidateDocumentCategory[])
      .flatMap((category) => (uploaded[category] ?? []).map((file) => ({ category, file })));

    if (!uploaded.recommendation?.[0] || !uploaded.criminalRecord?.[0]) {
      res.status(400).json({ error: "Adjunta la carta de recomendación y el certificado de antecedentes." });
      return;
    }
    if (categorizedFiles.reduce((total, item) => total + item.file.size, 0) > 12 * 1024 * 1024) {
      res.status(413).json({ error: "El tamaño total de los archivos no puede superar 12 MB." });
      return;
    }
    if (categorizedFiles.some(({ file }) => file.size === 0 || !detectCandidateDocumentContentType(file))) {
      res.status(400).json({ error: "Adjunta archivos PDF, JPG o PNG válidos." });
      return;
    }
    const attachments: CandidateDocumentAttachment[] = categorizedFiles.map(({ category, file }) => ({
      category,
      originalName: file.originalname,
      contentType: detectCandidateDocumentContentType(file) ?? "application/octet-stream",
      buffer: file.buffer,
    }));

    const [claim] = await db
      .update(assessmentSessionsTable)
      .set({ documentsEmailStatus: "sending" satisfies CandidateDocumentsEmailStatus })
      .where(
        and(
          eq(assessmentSessionsTable.id, session.id),
          eq(assessmentSessionsTable.status, "in_progress"),
          eq(assessmentSessionsTable.currentQuestionIndex, 0),
          eq(assessmentSessionsTable.questionnaireStarted, false),
          eq(assessmentSessionsTable.documentsEmailStatus, "not_sent"),
        ),
      )
      .returning({ id: assessmentSessionsTable.id });
    if (!claim) {
      res.status(409).json({ error: "Ya se intentó enviar documentos para esta postulación." });
      return;
    }

    try {
      await sendCandidateDocumentsEmail({
        fullName: session.fullName,
        email: session.email,
        role: session.role,
        sessionId: session.id,
        attachments,
      });
      await db
        .update(assessmentSessionsTable)
        .set({
          documentsEmailStatus: "sent",
          currentQuestionStartedAt: new Date(),
        })
        .where(eq(assessmentSessionsTable.id, session.id));
      res.json(SendCandidateDocumentsResponse.parse({
        sent: true,
        attachmentCount: attachments.length,
      }));
    } catch (error) {
      await db
        .update(assessmentSessionsTable)
        .set({
          documentsEmailStatus: "failed",
          currentQuestionStartedAt: new Date(),
        })
        .where(eq(assessmentSessionsTable.id, session.id));
      req.log.error({
        sessionId: session.id,
        errorType: error instanceof Error ? error.name : "unknown",
      }, "Candidate documents email failed");
      res.status(502).json({
        error: "No pudimos confirmar el envío. La evaluación no comenzará hasta que el equipo de selección confirme la recepción de los documentos.",
      });
    }
  },
);

router.post("/preinterview/sessions/:token/begin", async (req, res): Promise<void> => {
  const parsed = BeginAssessmentQuestionnaireParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: "El enlace de postulación no es válido." });
    return;
  }
  const [session] = await db
    .select()
    .from(assessmentSessionsTable)
    .where(eq(assessmentSessionsTable.tokenHash, tokenHash(parsed.data.token)))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "No se encontró la evaluación." });
    return;
  }
  if (session.status !== "in_progress" || session.currentQuestionIndex !== 0) {
    res.status(409).json({ error: "Esta evaluación ya comenzó y no se puede reiniciar." });
    return;
  }
  if (session.questionnaireStarted) {
    const state = await stateForSession(session, parsed.data.token);
    res.json(BeginAssessmentQuestionnaireResponse.parse(state));
    return;
  }
  if (
    session.documentsRequired &&
    (!session.documentsConsent || session.documentsEmailStatus !== "sent")
  ) {
    res.status(409).json({ error: "Adjunta y envía la carta de recomendación y el certificado de antecedentes antes de comenzar." });
    return;
  }
  const [started] = await db
    .update(assessmentSessionsTable)
    .set({ currentQuestionStartedAt: new Date(), questionnaireStarted: true })
    .where(
      and(
        eq(assessmentSessionsTable.id, session.id),
        eq(assessmentSessionsTable.status, "in_progress"),
        eq(assessmentSessionsTable.currentQuestionIndex, 0),
        eq(assessmentSessionsTable.questionnaireStarted, false),
      ),
    )
    .returning();
  if (!started) {
    res.status(409).json({ error: "Esta evaluación ya comenzó y no se puede reiniciar." });
    return;
  }
  const state = await stateForSession(started, parsed.data.token);
  res.json(BeginAssessmentQuestionnaireResponse.parse(state));
});

router.get("/preinterview/sessions/:token", async (req, res): Promise<void> => {
  const parsed = GetAssessmentSessionParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const result = await updateAndNotify(parsed.data.token);
  if (!result.state && result.conflict) {
    res.status(409).json({ error: "La evaluación todavía no comenzó. Completa primero el envío de los documentos requeridos." });
    return;
  }
  if (!result.state) {
    res.status(404).json({ error: "No se encontró la evaluación." });
    return;
  }
  res.json(GetAssessmentSessionResponse.parse(result.state));
});

router.patch("/preinterview/sessions/:token/answer", async (req, res): Promise<void> => {
  const params = SaveAssessmentAnswerParams.safeParse(req.params);
  const body = SaveAssessmentAnswerBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({
      error: !params.success ? params.error.message : body.error?.message ?? "Solicitud inválida.",
    });
    return;
  }

  const result = await updateAndNotify(params.data.token, body.data);
  if (!result.state && result.conflict) {
    res.status(409).json({ error: "La evaluación todavía no comenzó. Completa primero el envío de los documentos requeridos." });
    return;
  }
  if (!result.state) {
    res.status(404).json({ error: "No se encontró la evaluación." });
    return;
  }
  if (result.conflict) {
    res.status(409).json({ error: "El tiempo de esta pregunta terminó." });
    return;
  }
  res.json(SaveAssessmentAnswerResponse.parse({ saved: true, answer: body.data.answer }));
});

router.post("/preinterview/sessions/:token/advance", async (req, res): Promise<void> => {
  const params = AdvanceAssessmentSessionParams.safeParse(req.params);
  const body = AdvanceAssessmentSessionBody.safeParse(req.body);
  if (!params.success || !body.success) {
    res.status(400).json({
      error: !params.success ? params.error.message : body.error?.message ?? "Solicitud inválida.",
    });
    return;
  }

  const result = await advanceAndNotify(params.data.token, body.data);
  if (!result.state && result.conflict) {
    res.status(409).json({ error: "La evaluación todavía no comenzó. Completa primero el envío de los documentos requeridos." });
    return;
  }
  if (!result.state) {
    res.status(404).json({ error: "No se encontró la evaluación." });
    return;
  }
  if (result.conflict) {
    res.status(409).json({ error: "La pregunta actual cambió; vuelve a cargar la evaluación." });
    return;
  }
  res.json(AdvanceAssessmentSessionResponse.parse(result.state));
});

router.get("/preinterview/chat/messages", async (req, res): Promise<void> => {
  const parsed = GetCandidateChatMessagesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: "El enlace de conversación no es válido." });
    return;
  }
  const [session] = await db
    .select()
    .from(assessmentSessionsTable)
    .where(eq(assessmentSessionsTable.chatAccessTokenHash, tokenHash(parsed.data.accessToken)))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "No se encontró la conversación." });
    return;
  }
  if (session.status !== "completed") {
    res.status(409).json({ error: "El chat estará disponible cuando completes la evaluación." });
    return;
  }
  if (!session.chatEnabled) {
    res.json(GetCandidateChatMessagesResponse.parse({
      enabled: false,
      chatAccessReady: true,
      messages: [],
    }));
    return;
  }
  res.json(GetCandidateChatMessagesResponse.parse({
    enabled: true,
    chatAccessReady: true,
    messages: await listChatMessages(session.id),
  }));
});

router.post("/preinterview/chat/messages", async (req, res): Promise<void> => {
  const params = SendCandidateChatMessageQueryParams.safeParse(req.query);
  const body = SendCandidateChatMessageBody.safeParse(req.body);
  if (!params.success || !body.success || !body.data?.message.trim()) {
    res.status(400).json({ error: "Escribe un mensaje para enviarlo." });
    return;
  }
  const result = await saveChatMessage(
    eq(assessmentSessionsTable.chatAccessTokenHash, tokenHash(params.data.accessToken)),
    "candidate",
    body.data.message.trim(),
  );
  if (result.status === "not_found") {
    res.status(404).json({ error: "No se encontró la conversación." });
    return;
  }
  if (result.status === "not_completed") {
    res.status(409).json({ error: "El chat estará disponible cuando completes la evaluación." });
    return;
  }
  if (result.status === "disabled") {
    res.status(403).json({ error: "El equipo de selección todavía no habilita el chat." });
    return;
  }
  const message = result.message;
  res.status(201).json(SendCandidateChatMessageResponse.parse({
    message: {
      id: message.id,
      sender: message.sender,
      message: message.message,
      createdAt: message.createdAt.toISOString(),
    },
  }));
});

adminRouter.use(requireAssessmentAdmin);

async function getOrCreateInvitationSettings() {
  const id = "default";
  const [existing] = await db
    .select()
    .from(assessmentInvitationSettingsTable)
    .where(eq(assessmentInvitationSettingsTable.id, id))
    .limit(1);
  if (existing) {
    if (existing.messageTemplate.includes("{{enlace}}")) return existing;

    const defaultParagraphs = DEFAULT_INVITATION_MESSAGE_TEMPLATE.split("\n\n");
    const migratedTemplate = [
      "Hola {{nombre}},",
      existing.messageTemplate.trim(),
      ...defaultParagraphs.slice(2),
    ].join("\n\n");
    const [migrated] = await db
      .update(assessmentInvitationSettingsTable)
      .set({ messageTemplate: migratedTemplate, updatedAt: new Date() })
      .where(eq(assessmentInvitationSettingsTable.id, id))
      .returning();
    if (!migrated) throw new Error("No pudimos actualizar el mensaje de invitación.");
    return migrated;
  }

  await db
    .insert(assessmentInvitationSettingsTable)
    .values({ id, messageTemplate: DEFAULT_INVITATION_MESSAGE_TEMPLATE })
    .onConflictDoNothing();

  const [created] = await db
    .select()
    .from(assessmentInvitationSettingsTable)
    .where(eq(assessmentInvitationSettingsTable.id, id))
    .limit(1);
  if (!created) throw new Error("No pudimos cargar el mensaje de invitación.");
  return created;
}

adminRouter.get("/assessment/invitation-settings", async (_req, res): Promise<void> => {
  const settings = await getOrCreateInvitationSettings();
  res.json(GetAssessmentInvitationSettingsResponse.parse({
    messageTemplate: settings.messageTemplate,
    updatedAt: settings.updatedAt,
  }));
});

adminRouter.put("/assessment/invitation-settings", async (req, res): Promise<void> => {
  const parsed = SaveAssessmentInvitationSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const [settings] = await db
    .insert(assessmentInvitationSettingsTable)
    .values({ id: "default", messageTemplate: parsed.data.messageTemplate })
    .onConflictDoUpdate({
      target: assessmentInvitationSettingsTable.id,
      set: {
        messageTemplate: parsed.data.messageTemplate,
        updatedAt: new Date(),
      },
    })
    .returning();

  res.json(SaveAssessmentInvitationSettingsResponse.parse({
    messageTemplate: settings.messageTemplate,
    updatedAt: settings.updatedAt,
  }));
});

adminRouter.post("/assessment/invitations", async (req, res): Promise<void> => {
  const parsed = SendAssessmentInvitationBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const originHeader = req.get("origin");
  let origin: string;
  try {
    if (!originHeader) throw new Error("Missing origin");
    const parsedOrigin = new URL(originHeader);
    if (
      (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") ||
      parsedOrigin.origin !== originHeader
    ) {
      throw new Error("Invalid origin");
    }
    origin = parsedOrigin.origin;
  } catch {
    res.status(400).json({ error: "No pudimos determinar el enlace de la postulación." });
    return;
  }

  const questions = await listQuestions();
  const activeQuestions = questions.filter(
    (question) => question.role === parsed.data.role && question.active,
  );
  if (activeQuestions.length === 0) {
    res.status(400).json({ error: "Este cargo todavía no tiene preguntas activas." });
    return;
  }

  const estimatedMinutes = Math.ceil(
    activeQuestions.reduce((total, question) => total + question.timeLimitSeconds, 0) / 60,
  );
  const assessmentUrl = new URL(`/apply/${parsed.data.role}`, `${origin}/`).toString();
  const invitationSettings = await getOrCreateInvitationSettings();

  try {
    await sendCandidateInvitationEmail({
      ...parsed.data,
      estimatedMinutes,
      assessmentUrl,
      messageTemplate: invitationSettings.messageTemplate,
    });
  } catch (error) {
    req.log.error({ err: error }, "Candidate assessment invitation email failed");
    res.status(502).json({ error: "No pudimos enviar la invitación. Revisa la conexión de Gmail e inténtalo nuevamente." });
    return;
  }

  res.json(SendAssessmentInvitationResponse.parse({
    sent: true,
    recipient: parsed.data.email,
    role: parsed.data.role,
  }));
});

adminRouter.post("/assessment/invitations/bulk", async (req, res): Promise<void> => {
  const parsed = SendBulkAssessmentInvitationsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const emails = [...new Set(parsed.data.emails.map((email) => email.trim().toLowerCase()))];
  const originHeader = req.get("origin");
  let origin: string;
  try {
    if (!originHeader) throw new Error("Missing origin");
    const parsedOrigin = new URL(originHeader);
    if (
      (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") ||
      parsedOrigin.origin !== originHeader
    ) {
      throw new Error("Invalid origin");
    }
    origin = parsedOrigin.origin;
  } catch {
    res.status(400).json({ error: "No pudimos determinar el enlace de la postulación." });
    return;
  }

  const questions = await listQuestions();
  const activeQuestions = questions.filter(
    (question) => question.role === parsed.data.role && question.active,
  );
  if (activeQuestions.length === 0) {
    res.status(400).json({ error: "Este cargo todavía no tiene preguntas activas." });
    return;
  }

  const estimatedMinutes = Math.ceil(
    activeQuestions.reduce((total, question) => total + question.timeLimitSeconds, 0) / 60,
  );
  const assessmentUrl = new URL(`/apply/${parsed.data.role}`, `${origin}/`).toString();
  const invitationSettings = await getOrCreateInvitationSettings();
  const results: BulkAssessmentInvitationResult["results"] = [];

  for (const email of emails) {
    try {
      await sendCandidateInvitationEmail({
        email,
        role: parsed.data.role,
        estimatedMinutes,
        assessmentUrl,
        messageTemplate: invitationSettings.messageTemplate,
      });
      results.push({ email, status: "sent" });
    } catch (error) {
      req.log.error({ err: error, role: parsed.data.role }, "Candidate bulk invitation email failed");
      results.push({ email, status: "failed" });
    }
  }

  res.json(SendBulkAssessmentInvitationsResponse.parse({
    sentCount: results.filter((result) => result.status === "sent").length,
    failedCount: results.filter((result) => result.status === "failed").length,
    results,
  }));
});

adminRouter.get("/assessment/overview", async (_req, res): Promise<void> => {
  const [totals] = await db
    .select({
      total: count(),
    })
    .from(assessmentSessionsTable);
  const [completed] = await db
    .select({ total: count() })
    .from(assessmentSessionsTable)
    .where(eq(assessmentSessionsTable.status, "completed"));
  const [inProgress] = await db
    .select({ total: count() })
    .from(assessmentSessionsTable)
    .where(eq(assessmentSessionsTable.status, "in_progress"));
  const recentRows = await db
    .select()
    .from(assessmentSessionsTable)
    .orderBy(desc(assessmentSessionsTable.createdAt))
    .limit(8);
  const recentSubmissions = await Promise.all(recentRows.map(async (session) => {
    const [answersCount] = await db
      .select({ total: count() })
      .from(assessmentAnswersTable)
      .where(eq(assessmentAnswersTable.sessionId, session.id));
    return {
      id: session.id,
      fullName: session.fullName,
      email: session.email,
      role: session.role,
      status: session.status as "in_progress" | "completed",
      createdAt: session.createdAt.toISOString(),
      completedAt: session.completedAt?.toISOString() ?? null,
      emailSentAt: session.emailSentAt?.toISOString() ?? null,
      notificationStatus: session.notificationStatus as "pending" | "sending" | "sent" | "failed",
      answerCount: answersCount.total,
    };
  }));
  res.json(GetAssessmentOverviewResponse.parse({
    totalSubmissions: totals.total,
    completedSubmissions: completed.total,
    inProgressSubmissions: inProgress.total,
    recentSubmissions,
  }));
});

adminRouter.get("/assessment/questions", async (_req, res): Promise<void> => {
  const questions = await listQuestions();
  res.json(GetAdminAssessmentQuestionsResponse.parse({
    questions: questions.map((question) => ({
      id: question.id,
      role: question.role,
      title: question.title,
      prompt: question.prompt,
      timeLimitSeconds: question.timeLimitSeconds,
      position: question.position,
      active: question.active,
    })),
  }));
});

adminRouter.put("/assessment/questions", async (req, res): Promise<void> => {
  const parsed = SaveAdminAssessmentQuestionsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const { role, questions } = parsed.data;
  if (!validRole(role) || questions.length === 0 || !questions.some((question) => question.active)) {
    res.status(400).json({ error: "Cada cargo debe conservar al menos una pregunta." });
    return;
  }
  const ids = new Set<string>();
  for (const question of questions) {
    if (
      question.role !== role ||
      !question.id.trim() ||
      !question.title.trim() ||
      !question.prompt.trim() ||
      question.title.length > 160 ||
      question.prompt.length > 3000 ||
      !Number.isInteger(question.timeLimitSeconds) ||
      question.timeLimitSeconds < 30 ||
      question.timeLimitSeconds > 900 ||
      ids.has(question.id)
    ) {
      res.status(400).json({
        error: "Revisa los textos, el orden y los tiempos (entre 30 segundos y 15 minutos).",
      });
      return;
    }
    ids.add(question.id);
  }

  await db.transaction(async (tx) => {
    for (const [index, question] of questions.entries()) {
      await tx
        .insert(assessmentQuestionsTable)
        .values({
          id: question.id,
          role,
          title: question.title.trim(),
          prompt: question.prompt.trim(),
          timeLimitSeconds: question.timeLimitSeconds,
          position: index + 1,
          active: question.active,
        })
        .onConflictDoUpdate({
          target: assessmentQuestionsTable.id,
          set: {
            title: question.title.trim(),
            prompt: question.prompt.trim(),
            timeLimitSeconds: question.timeLimitSeconds,
            position: index + 1,
            active: question.active,
            updatedAt: new Date(),
          },
        });
    }
    await tx
      .delete(assessmentQuestionsTable)
      .where(
        and(
          eq(assessmentQuestionsTable.role, role),
          notInArray(assessmentQuestionsTable.id, Array.from(ids)),
        ),
      );
  });

  const allQuestions = await listQuestions();
  res.json(SaveAdminAssessmentQuestionsResponse.parse({
    questions: allQuestions.map((question) => ({
      id: question.id,
      role: question.role,
      title: question.title,
      prompt: question.prompt,
      timeLimitSeconds: question.timeLimitSeconds,
      position: question.position,
      active: question.active,
    })),
  }));
});

adminRouter.get("/assessment/submissions", async (_req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(assessmentSessionsTable)
    .orderBy(desc(assessmentSessionsTable.createdAt))
    .limit(200);
  const submissions = await Promise.all(rows.map(async (session) => {
    const [answersCount] = await db
      .select({ total: count() })
      .from(assessmentAnswersTable)
      .where(eq(assessmentAnswersTable.sessionId, session.id));
    return {
      id: session.id,
      fullName: session.fullName,
      email: session.email,
      role: session.role,
      status: session.status as "in_progress" | "completed",
      createdAt: session.createdAt.toISOString(),
      completedAt: session.completedAt?.toISOString() ?? null,
      emailSentAt: session.emailSentAt?.toISOString() ?? null,
      notificationStatus: session.notificationStatus as "pending" | "sending" | "sent" | "failed",
      answerCount: answersCount.total,
    };
  }));
  res.json(ListAssessmentSubmissionsResponse.parse({ submissions }));
});

adminRouter.get("/assessment/submissions/:id", async (req, res): Promise<void> => {
  const parsed = GetAssessmentSubmissionParams.safeParse(req.params);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const [session] = await db
    .select()
    .from(assessmentSessionsTable)
    .where(eq(assessmentSessionsTable.id, parsed.data.id))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "No se encontró la postulación." });
    return;
  }

  const answers = await db
    .select()
    .from(assessmentAnswersTable)
    .where(eq(assessmentAnswersTable.sessionId, session.id))
    .orderBy(asc(assessmentAnswersTable.questionIndex));
  res.json(GetAssessmentSubmissionResponse.parse({
    submission: {
      id: session.id,
      fullName: session.fullName,
      email: session.email,
      role: session.role,
      status: session.status as "in_progress" | "completed",
      createdAt: session.createdAt.toISOString(),
      completedAt: session.completedAt?.toISOString() ?? null,
      emailSentAt: session.emailSentAt?.toISOString() ?? null,
      notificationStatus: session.notificationStatus as "pending" | "sending" | "sent" | "failed",
      answerCount: answers.length,
    },
    phone: session.phone,
    availability: session.availability,
    salaryExpectation: session.salaryExpectation,
    answers: answers.map((answer) => ({
      questionId: answer.questionId,
      title: answer.titleSnapshot,
      prompt: answer.promptSnapshot,
      answer: answer.answer,
      timeSpentSeconds: answer.timeSpentSeconds,
    })),
  }));
});

adminRouter.get("/assessment/submissions/:id/messages", async (req, res): Promise<void> => {
  const parsed = GetAdminAssessmentChatMessagesParams.safeParse(req.params);
  if (!parsed.success || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(parsed.data?.id ?? "")) {
    res.status(404).json({ error: "No se encontró la postulación." });
    return;
  }
  const [session] = await db
    .select()
    .from(assessmentSessionsTable)
    .where(eq(assessmentSessionsTable.id, parsed.data.id))
    .limit(1);
  if (!session) {
    res.status(404).json({ error: "No se encontró la postulación." });
    return;
  }
  if (session.status !== "completed") {
    res.status(409).json({ error: "El chat estará disponible cuando la persona complete la evaluación." });
    return;
  }
  res.json(GetAdminAssessmentChatMessagesResponse.parse({
    enabled: session.chatEnabled,
    chatAccessReady: session.chatAccessTokenHash !== null,
    messages: await listChatMessages(session.id),
  }));
});

adminRouter.post("/assessment/submissions/:id/messages", async (req, res): Promise<void> => {
  const params = SendAdminAssessmentChatMessageParams.safeParse(req.params);
  const body = SendAdminAssessmentChatMessageBody.safeParse(req.body);
  if (
    !params.success ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.data?.id ?? "") ||
    !body.success ||
    !body.data?.message.trim()
  ) {
    res.status(400).json({ error: "Escribe un mensaje para enviarlo." });
    return;
  }
  const result = await saveChatMessage(
    eq(assessmentSessionsTable.id, params.data.id),
    "admin",
    body.data.message.trim(),
  );
  if (result.status === "not_found") {
    res.status(404).json({ error: "No se encontró la postulación." });
    return;
  }
  if (result.status === "not_completed") {
    res.status(409).json({ error: "El chat estará disponible cuando la persona complete la evaluación." });
    return;
  }
  if (result.status === "disabled") {
    res.status(403).json({ error: "Habilita el chat antes de responder." });
    return;
  }
  const message = result.message;
  res.status(201).json(SendAdminAssessmentChatMessageResponse.parse({
    message: {
      id: message.id,
      sender: message.sender,
      message: message.message,
      createdAt: message.createdAt.toISOString(),
    },
  }));
});

adminRouter.patch("/assessment/submissions/:id/chat-access", async (req, res): Promise<void> => {
  const params = UpdateAdminAssessmentChatAccessParams.safeParse(req.params);
  const body = UpdateAdminAssessmentChatAccessBody.safeParse(req.body);
  if (
    !params.success ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(params.data?.id ?? "") ||
    !body.success
  ) {
    res.status(400).json({ error: "La solicitud para cambiar el acceso al chat no es válida." });
    return;
  }
  const [updated] = await db
    .update(assessmentSessionsTable)
    .set({ chatEnabled: body.data.enabled })
    .where(and(
      eq(assessmentSessionsTable.id, params.data.id),
      eq(assessmentSessionsTable.status, "completed"),
      body.data.enabled ? isNotNull(assessmentSessionsTable.chatAccessTokenHash) : undefined,
    ))
    .returning({ enabled: assessmentSessionsTable.chatEnabled });
  if (!updated) {
    const [session] = await db
      .select({
        id: assessmentSessionsTable.id,
        status: assessmentSessionsTable.status,
        chatAccessTokenHash: assessmentSessionsTable.chatAccessTokenHash,
      })
      .from(assessmentSessionsTable)
      .where(eq(assessmentSessionsTable.id, params.data.id))
      .limit(1);
    if (!session) {
      res.status(404).json({ error: "No se encontró la postulación." });
      return;
    }
    if (session.status === "completed" && body.data.enabled && !session.chatAccessTokenHash) {
      res.status(409).json({ error: "Esta postulación no tiene un enlace de conversación disponible." });
      return;
    }
    res.status(409).json({ error: "Solo puedes cambiar el acceso después de completar la evaluación." });
    return;
  }
  res.json(UpdateAdminAssessmentChatAccessResponse.parse(updated));
});

router.use("/admin", adminRouter);

export default router;

