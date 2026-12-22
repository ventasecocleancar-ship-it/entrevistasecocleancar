import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export type AssessmentRole = "worker" | "shift_manager";
export type CandidateDocumentsEmailStatus = "not_sent" | "sending" | "sent" | "failed";

export type QuestionSnapshot = {
  id: string;
  title: string;
  prompt: string;
  timeLimitSeconds: number;
  position: number;
};

export const assessmentQuestionsTable = pgTable(
  "assessment_questions",
  {
    id: text("id").primaryKey(),
    role: text("role").$type<AssessmentRole>().notNull(),
    title: text("title").notNull(),
    prompt: text("prompt").notNull(),
    timeLimitSeconds: integer("time_limit_seconds").notNull(),
    position: integer("position").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [index("assessment_questions_role_position_idx").on(table.role, table.position)],
);

export const assessmentSessionsTable = pgTable(
  "assessment_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenHash: text("token_hash").notNull().unique(),
    role: text("role").$type<AssessmentRole>().notNull(),
    fullName: text("full_name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    availability: text("availability"),
    salaryExpectation: text("salary_expectation"),
    consent: boolean("consent").notNull(),
    documentsConsent: boolean("documents_consent").notNull().default(false),
    documentsRequired: boolean("documents_required").notNull().default(false),
    questionnaireStarted: boolean("questionnaire_started").notNull().default(false),
    status: text("status").notNull().default("in_progress"),
    questionSnapshot: jsonb("question_snapshot")
      .$type<QuestionSnapshot[]>()
      .notNull(),
    currentQuestionIndex: integer("current_question_index").notNull().default(0),
    currentQuestionStartedAt: timestamp("current_question_started_at", {
      withTimezone: true,
    })
      .notNull()
      .defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    notificationStatus: text("notification_status").notNull().default("pending"),
    documentsEmailStatus: text("documents_email_status")
      .$type<CandidateDocumentsEmailStatus>()
      .notNull()
      .default("not_sent"),
    notificationLockedAt: timestamp("notification_locked_at", {
      withTimezone: true,
    }),
    emailError: text("email_error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("assessment_sessions_role_created_idx").on(table.role, table.createdAt),
    index("assessment_sessions_status_idx").on(table.status),
  ],
);

export const assessmentAnswersTable = pgTable(
  "assessment_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => assessmentSessionsTable.id, { onDelete: "cascade" }),
    questionId: text("question_id").notNull(),
    questionIndex: integer("question_index").notNull(),
    titleSnapshot: text("title_snapshot").notNull(),
    promptSnapshot: text("prompt_snapshot").notNull(),
    answer: text("answer").notNull().default(""),
    timeSpentSeconds: integer("time_spent_seconds").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique("assessment_answers_session_question_unique").on(
      table.sessionId,
      table.questionId,
    ),
    index("assessment_answers_session_idx").on(table.sessionId),
  ],
);

