import type { AssessmentRole } from "@workspace/db";

export type DefaultQuestion = {
  id: string;
  role: AssessmentRole;
  title: string;
  prompt: string;
  timeLimitSeconds: number;
  position: number;
  active: boolean;
};

const workerQuestions: Omit<DefaultQuestion, "role">[] = [
  {
    id: "worker-pressure",
    title: "Presión, orden y rapidez",
    prompt:
      "Cuéntanos de una ocasión en que tuviste varias tareas o poco tiempo. ¿Qué hiciste tú para organizar el espacio o el trabajo y mantener la calidad mientras avanzabas? ¿Qué resultado hubo? Si no tienes experiencia laboral, describe cómo actuarías con varios autos esperando.",
    timeLimitSeconds: 180,
    position: 1,
    active: true,
  },
  {
    id: "worker-quality",
    title: "Calidad bajo demanda",
    prompt:
      "Hay varios autos esperando y estás terminando uno. ¿Qué revisarías antes de entregarlo? Si notas que no alcanzarás el estándar dentro del tiempo previsto, ¿qué harías y a quién avisarías?",
    timeLimitSeconds: 120,
    position: 2,
    active: true,
  },
  {
    id: "worker-accountability",
    title: "Responsabilidad ante un error",
    prompt:
      "Después de entregar un auto, te das cuenta de que omitiste un detalle del servicio. ¿Qué harías a continuación?",
    timeLimitSeconds: 120,
    position: 3,
    active: true,
  },
  {
    id: "worker-customer",
    title: "Trato al cliente",
    prompt:
      "Un cliente te dice que quedó una zona con manchas y hay otros autos esperando. ¿Qué le responderías y cuál sería tu primer paso?",
    timeLimitSeconds: 120,
    position: 4,
    active: true,
  },
  {
    id: "worker-sales",
    title: "Venta responsable",
    prompt:
      "Un cliente pregunta por un servicio adicional. ¿Cómo averiguarías si realmente le sirve, cómo explicarías su beneficio y precio, y qué harías si no lo quiere?",
    timeLimitSeconds: 120,
    position: 5,
    active: true,
  },
  {
    id: "worker-commitment",
    title: "Asistencia y compromiso laboral",
    prompt:
      "¿Qué haces para llegar preparado/a y cumplir el horario acordado? Si alguna vez tuviste un problema que afectó tu asistencia o puntualidad, ¿cómo lo comunicaste?",
    timeLimitSeconds: 120,
    position: 6,
    active: true,
  },
];

export const DEFAULT_QUESTIONS: DefaultQuestion[] = [
  ...workerQuestions.map((question) => ({ ...question, role: "worker" as const })),
  ...workerQuestions.map((question) => ({
    ...question,
    id: question.id.replace("worker-", "manager-"),
    role: "shift_manager" as const,
  })),
  {
    id: "manager-prioritization",
    role: "shift_manager",
    title: "Priorizar y distribuir el trabajo",
    prompt:
      "Llegan varios autos juntos, el equipo está ocupado y hay una entrega próxima. ¿Cómo decides el orden, distribuyes tareas y verificas que la calidad se mantenga?",
    timeLimitSeconds: 180,
    position: 7,
    active: true,
  },
  {
    id: "manager-coaching",
    role: "shift_manager",
    title: "Corregir un atajo que afecta la calidad",
    prompt:
      "Observas que una persona del equipo está omitiendo una revisión para terminar más rápido. ¿Qué haces en ese momento y cómo evitas que se repita?",
    timeLimitSeconds: 180,
    position: 8,
    active: true,
  },
  {
    id: "manager-sales-team",
    role: "shift_manager",
    title: "Venta responsable con metas",
    prompt:
      "¿Cómo motivarías al equipo a ofrecer servicios adicionales sin presionar al cliente ni prometer algo que el servicio no incluye?",
    timeLimitSeconds: 120,
    position: 9,
    active: true,
  },
  {
    id: "manager-handover",
    role: "shift_manager",
    title: "Cierre y entrega del turno",
    prompt:
      "Al terminar el turno, ¿qué información, pendientes o problemas dejarías registrados para la siguiente persona encargada?",
    timeLimitSeconds: 120,
    position: 10,
    active: true,
  },
];

