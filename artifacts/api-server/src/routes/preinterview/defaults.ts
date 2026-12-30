import type { AssessmentRole } from "@workspace/db";

export const DEFAULT_INVITATION_MESSAGE_TEMPLATE =
  `Hola {{nombre}},

Gracias por tu interés en formar parte de Ecoclean Car. Como siguiente paso, te invitamos a completar la preentrevista en línea para el cargo de {{cargo}}.

Te tomará aproximadamente {{minutos}}. Verás una pregunta a la vez; tus respuestas se guardan automáticamente y puedes avanzar antes si terminas.

Te pedimos responder con tus propias palabras, sin usar inteligencia artificial ni ayuda externa. Busca un momento tranquilo para completar la evaluación.

Comenzar la preentrevista:
{{enlace}}

Gracias por considerar ser parte de Ecoclean Car.

Saludos,
Equipo de selección
Ecoclean Car
reclutamientoecocleancar@gmail.com`;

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

const managerQuestions: Omit<DefaultQuestion, "role">[] = [
  {
    id: "manager-pressure",
    title: "Liderazgo y priorización bajo demanda",
    prompt:
      "Describe una situación en que tuviste que liderar a un equipo con alta demanda. ¿Qué acción específica tomaste para mantener el orden y la motivación? ¿Cómo asignaste las tareas para cumplir los tiempos sin comprometer la calidad?",
    timeLimitSeconds: 180,
    position: 1,
    active: true,
  },
  {
    id: "manager-quality",
    title: "Inspección final y retroalimentación",
    prompt:
      "Estás por entregar un vehículo y notas que se omitieron detalles importantes del acabado, con el cliente esperando. ¿Cómo corriges el vehículo y qué le comunicas al cliente? Después, ¿cómo conversas con el operario para evitar que vuelva a ocurrir?",
    timeLimitSeconds: 180,
    position: 2,
    active: true,
  },
  {
    id: "manager-accountability",
    title: "Cumplimiento de protocolos",
    prompt:
      "Cuéntanos de una vez en que un integrante del equipo ignoró un protocolo de trabajo. ¿Cómo interviniste, qué medida tomaste para proteger el servicio y cuál fue el resultado a corto plazo?",
    timeLimitSeconds: 120,
    position: 3,
    active: true,
  },
  {
    id: "manager-customer",
    title: "Seguridad y uso de elementos de protección",
    prompt:
      "Observas que un operario está trabajando sin su equipo de protección personal. ¿Qué haces de inmediato para evitar un accidente? ¿Cómo le explicas la medida y qué seguimiento haces antes de reanudar el trabajo?",
    timeLimitSeconds: 120,
    position: 4,
    active: true,
  },
  {
    id: "manager-sales",
    title: "Control de productos e inventario",
    prompt:
      "¿Qué método usarías para registrar el consumo de productos por vehículo, controlar el stock, evitar desperdicios y avisar a tiempo cuando sea necesario reponerlos?",
    timeLimitSeconds: 120,
    position: 5,
    active: true,
  },
  {
    id: "manager-prioritization",
    title: "Orden y limpieza al cierre",
    prompt:
      "Llega la hora de cerrar la sucursal, pero está desordenada y el piso está sucio. ¿Cómo organizas al equipo para dejar el lugar limpio y seguro, y qué pendientes informarías al siguiente turno?",
    timeLimitSeconds: 120,
    position: 6,
    active: true,
  },
  {
    id: "manager-coaching",
    title: "Metas mensuales y venta responsable",
    prompt:
      "¿Cómo convertirías las metas mensuales en objetivos diarios para el equipo, revisarías los avances y apoyarías las ventas de servicios adicionales sin presionar al cliente?",
    timeLimitSeconds: 180,
    position: 7,
    active: true,
  },
  {
    id: "manager-sales-team",
    title: "Uniforme y presentación",
    prompt:
      "Al comenzar el turno notas que un operario no lleva el uniforme completo. ¿Cómo abordarías la situación para cumplir el estándar de presentación con respeto y de manera consistente?",
    timeLimitSeconds: 90,
    position: 8,
    active: true,
  },
  {
    id: "manager-handover",
    title: "Experiencia con máquinas de cobro",
    prompt:
      "Cuéntanos brevemente qué experiencia tienes usando máquinas de cobro. Si no las has utilizado, ¿cómo actuarías ante un cobro rechazado o una diferencia en el comprobante?",
    timeLimitSeconds: 90,
    position: 9,
    active: true,
  },
  {
    id: "manager-commitment",
    title: "Compromiso y asistencia",
    prompt:
      "¿Qué haces para cumplir los horarios y responsabilidades del turno? Si surge un problema que afectaría tu asistencia o puntualidad, ¿cómo lo comunicarías y con cuánta anticipación?",
    timeLimitSeconds: 120,
    position: 10,
    active: true,
  },
];

export const DEFAULT_QUESTIONS: DefaultQuestion[] = [
  ...workerQuestions.map((question) => ({ ...question, role: "worker" as const })),
  ...managerQuestions.map((question) => ({
    ...question,
    role: "shift_manager" as const,
  })),
];

