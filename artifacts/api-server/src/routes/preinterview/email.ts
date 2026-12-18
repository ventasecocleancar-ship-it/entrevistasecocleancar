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

