import nodemailer from "nodemailer";
import type { Transporter } from "nodemailer";
import { and, eq, isNull } from "drizzle-orm";
import {
  assessmentAnswersTable,
  assessmentSessionsTable,
  db,
} from "@workspace/db";
import type { AssessmentRole } from "@workspace/db";
import { logger } from "../../lib/logger";

function formatRole(role: AssessmentRole): string {
  return role === "shift_manager" ? "Encargado/a de turno" : "Trabajador/a de lavado";
}

function formatInvitationMessage(
  template: string,
  fullName: string | undefined,
  role: AssessmentRole,
): string {
  return template
    .replaceAll("{{nombre}}", fullName?.trim() || "postulante")
    .replaceAll("{{cargo}}", formatRole(role));
}

let transporter: Transporter | undefined;

function getGmailCredentials(): { user: string; pass: string } {
  const user = process.env.GMAIL_USER?.trim();
  const pass = process.env.GMAIL_APP_PASSWORD?.trim();
  if (!user || !pass) {
    throw new Error("Configura GMAIL_USER y GMAIL_APP_PASSWORD para enviar correos.");
  }
  return { user, pass };
}

function getTransporter(): Transporter {
  if (transporter) return transporter;
  const { user, pass } = getGmailCredentials();
  transporter = nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    pool: true,
    maxConnections: 3,
    auth: { user, pass },
  });
  return transporter;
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

  const { user } = getGmailCredentials();
  await getTransporter().sendMail({
    from: { name: "Ecoclean Car", address: user },
    to: recipient,
    ...(replyTo && replyTo !== recipient ? { replyTo } : {}),
    subject: `Documentos de postulación Ecoclean Car · ${fullName}`,
    text: body,
    attachments: attachments.map((attachment) => ({
      filename: safeAttachmentFilename(attachment.category, attachment.originalName),
      content: attachment.buffer,
      contentType: attachment.contentType,
    })),
  });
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

    const { user } = getGmailCredentials();
    await getTransporter().sendMail({
      from: { name: "Ecoclean Car", address: user },
      to: recipient,
      subject: `Nueva evaluación Ecoclean Car · ${claim.fullName}`,
      text: lines.join("\r\n"),
    });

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
  messageTemplate,
}: {
  email: string;
  fullName?: string;
  role: AssessmentRole;
  estimatedMinutes: number;
  assessmentUrl: string;
  messageTemplate: string;
}): Promise<void> {
  const safeName = fullName?.replace(/\s+/g, " ").trim();
  const greeting = safeName ? `Hola ${safeName},` : "Hola,";
  const lines = [
    greeting,
    "",
    formatInvitationMessage(messageTemplate, safeName, role),
    "",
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
  const { user } = getGmailCredentials();
  await getTransporter().sendMail({
    from: { name: "Ecoclean Car", address: user },
    to: email,
    ...(replyTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo) ? { replyTo } : {}),
    subject: "Gracias por tu interés en Ecoclean Car · Invitación a preentrevista",
    text: lines.join("\r\n"),
  });
}

