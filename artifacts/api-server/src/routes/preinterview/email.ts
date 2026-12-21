import { randomUUID } from "node:crypto";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { and, eq, isNull } from "drizzle-orm";
import {
  assessmentAnswersTable,
  assessmentSessionsTable,
  db,
} from "@workspace/db";
import type { AssessmentRole } from "@workspace/db";
import { logger } from "../../lib/logger";

const connectors = new ReplitConnectors();

function formatRole(role: AssessmentRole): string {
  return role === "shift_manager" ? "Encargado/a de turno" : "Trabajador/a de lavado";
}

function encodeHeader(value: string): string {
  return `=?UTF-8?B?${Buffer.from(value, "utf8").toString("base64")}?=`;
}

export type CandidateDocumentCategory = "recommendation" | "criminalRecord" | "additional";

export type CandidateDocumentAttachment = {
  category: CandidateDocumentCategory;
  originalName: string;
  contentType: string;
  buffer: Buffer;
};

const documentCategoryLabels: Record<CandidateDocumentCategory, string> = {
  recommendation: "Carta de recomendación",
  criminalRecord: "Certificado de antecedentes",
  additional: "Archivo adicional",
};

function wrapBase64(value: string): string {
  return value.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function safeAttachmentFilename(category: CandidateDocumentCategory, originalName: string): string {
  const extension = originalName.toLowerCase().match(/\.(pdf|jpe?g|png)$/)?.[0] ?? ".bin";
  const safeBase = originalName
    .replace(/\.[^.]+$/, "")
    .replace(/[^\p{L}\p{N}._-]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 72) || "documento";
  return `${documentCategoryLabels[category]} - ${safeBase}${extension}`;
}

export async function sendCandidateDocumentsEmail({
  fullName,
  email,
  role,
  sessionId,
  attachments,
}: {
  fullName: string;
  email: string;
  role: AssessmentRole;
  sessionId: string;
  attachments: CandidateDocumentAttachment[];
}): Promise<void> {
  const recipient = process.env.NOTIFICATION_EMAIL?.trim();
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error("La dirección de notificación no está configurada.");
  }

  const replyTo = process.env.NOTIFICATION_EMAIL?.trim();
  const boundary = `ecoclean-${randomUUID()}`;
  const body = [
    "Documentos adjuntos para una postulación de Ecoclean Car.",
    "",
    `Postulante: ${fullName}`,
    `Cargo: ${formatRole(role)}`,
    `Correo: ${email}`,
    `Identificador interno: ${sessionId}`,
    "",
    "Archivos:",
    ...attachments.map((attachment) =>
      `- ${documentCategoryLabels[attachment.category]}: ${attachment.originalName}`,
    ),
    "",
    "Estos documentos se enviaron desde el formulario de preentrevista.",
  ].join("\r\n");

  const mimeParts = attachments.map((attachment) => {
    const filename = safeAttachmentFilename(attachment.category, attachment.originalName);
    const asciiFilename = filename.replace(/[^\x20-\x7E]/g, "_").replace(/["\\]/g, "_");
    const encodedFilename = encodeURIComponent(filename);
    return [
      `--${boundary}`,
      `Content-Type: ${attachment.contentType}; name="${asciiFilename}"; name*=UTF-8''${encodedFilename}`,
      `Content-Disposition: attachment; filename="${asciiFilename}"; filename*=UTF-8''${encodedFilename}`,
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(attachment.buffer.toString("base64")),
    ].join("\r\n");
  });

  const headers = [
    `To: ${recipient}`,
    ...(replyTo && replyTo !== recipient ? [`Reply-To: ${replyTo}`] : []),
    `Subject: ${encodeHeader(`Documentos de postulación Ecoclean Car · ${fullName}`)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ];
  const message = [
    ...headers,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    body,
    ...mimeParts,
    `--${boundary}--`,
    "",
  ].join("\r\n");

  const response = await connectors.proxy(
    "google-mail",
    "/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw: Buffer.from(message, "utf8").toString("base64url") }),
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Gmail respondió ${response.status}: ${detail.slice(0, 300)}`);
  }
}

export async function sendSubmissionNotification(sessionId: string): Promise<void> {
  const [claim] = await db
    .update(assessmentSessionsTable)
    .set({
      notificationStatus: "sending",
      notificationLockedAt: new Date(),
      emailError: null,
    })
    .where(
      and(
        eq(assessmentSessionsTable.id, sessionId),
        eq(assessmentSessionsTable.status, "completed"),
        isNull(assessmentSessionsTable.emailSentAt),
        eq(assessmentSessionsTable.notificationStatus, "pending"),
      ),
    )
    .returning();

  if (!claim) return;

  try {
    const recipient = process.env.NOTIFICATION_EMAIL?.trim();
    if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      throw new Error("La dirección de notificación no está configurada.");
    }

    const answers = await db
      .select()
      .from(assessmentAnswersTable)
      .where(eq(assessmentAnswersTable.sessionId, sessionId))
      .orderBy(assessmentAnswersTable.questionIndex);

    const lines = [
      "Nueva evaluación completada · Ecoclean Car",
      "",
      `Postulante: ${claim.fullName}`,
      `Cargo: ${formatRole(claim.role as AssessmentRole)}`,
      `Correo: ${claim.email}`,
      `Teléfono: ${claim.phone || "No informado"}`,
      `Disponibilidad: ${claim.availability || "No informada"}`,
      `Pretensión de renta: ${claim.salaryExpectation || "No informada"}`,
      `Fecha de término: ${claim.completedAt?.toLocaleString("es-CL") || "No informada"}`,
      "",
      "RESPUESTAS",
      "",
      ...answers.flatMap((answer, index) => [
        `${index + 1}. ${answer.titleSnapshot}`,
        answer.promptSnapshot,
        "",
        answer.answer.trim() || "(Sin respuesta)",
        "",
      ]),
      `Identificador interno: ${claim.id}`,
    ];

    const message = [
      `To: ${recipient}`,
      `Subject: ${encodeHeader(`Nueva evaluación Ecoclean Car · ${claim.fullName}`)}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: 8bit",
      "",
      lines.join("\r\n"),
    ].join("\r\n");

    const response = await connectors.proxy(
      "google-mail",
      "/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ raw: Buffer.from(message, "utf8").toString("base64url") }),
      },
    );

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`Gmail respondió ${response.status}: ${detail.slice(0, 300)}`);
    }

    await db
      .update(assessmentSessionsTable)
      .set({
        emailSentAt: new Date(),
        notificationStatus: "sent",
        notificationLockedAt: null,
        emailError: null,
      })
      .where(eq(assessmentSessionsTable.id, sessionId));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido al enviar el correo.";
    await db
      .update(assessmentSessionsTable)
      .set({
        notificationStatus: "failed",
        notificationLockedAt: null,
        emailError: message.slice(0, 500),
      })
      .where(eq(assessmentSessionsTable.id, sessionId));
    logger.error({ err: error, sessionId }, "Assessment email notification failed");
  }
}

export async function sendCandidateInvitationEmail({
  email,
  fullName,
  role,
  estimatedMinutes,
  assessmentUrl,
}: {
  email: string;
  fullName?: string;
  role: AssessmentRole;
  estimatedMinutes: number;
  assessmentUrl: string;
}): Promise<void> {
  const safeName = fullName?.replace(/\s+/g, " ").trim();
  const greeting = safeName ? `Hola ${safeName},` : "Hola,";
  const lines = [
    greeting,
    "",
    "Gracias por tu interés en formar parte de Ecoclean Car.",
    `Como siguiente paso, te invitamos a completar la preentrevista en línea para el cargo de ${formatRole(role)}.`,
    `Te tomará aproximadamente ${estimatedMinutes} minutos. Verás una pregunta a la vez; tus respuestas se guardan automáticamente y puedes avanzar antes si terminas.`,
    "",
    "Te pedimos responder con tus propias palabras, sin usar inteligencia artificial ni ayuda externa. Busca un momento tranquilo para completar la evaluación.",
    "",
    "Comenzar la preentrevista:",
    assessmentUrl,
    "",
    "Gracias por considerar ser parte de Ecoclean Car.",
    "",
    "Saludos,",
    "Equipo de selección",
    "Ecoclean Car",
    "contacto.ecocleancar@gmail.com",
  ];
  const replyTo = process.env.NOTIFICATION_EMAIL?.trim();
  const headers = [`To: ${email}`];
  if (replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) {
    headers.push(`Reply-To: ${replyTo}`);
  }
  const message = [
    ...headers,
    `Subject: ${encodeHeader("Gracias por tu interés en Ecoclean Car · Invitación a preentrevista")}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    "",
    lines.join("\r\n"),
  ].join("\r\n");

  const response = await connectors.proxy(
    "google-mail",
    "/gmail/v1/users/me/messages/send",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ raw: Buffer.from(message, "utf8").toString("base64url") }),
    },
  );

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Gmail respondió ${response.status}: ${detail.slice(0, 300)}`);
  }
}

