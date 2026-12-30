import { useEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, FormEvent, ReactNode } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ClerkProvider, SignIn, SignUp, useAuth, useClerk, useUser } from '@clerk/react';
import { publishableKeyFromHost } from '@clerk/shared/keys';
import { shadcn } from '@clerk/themes';
import { esES } from '@clerk/localizations';
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, CheckCircle2, ChevronRight,
  Clock3, FileText, LockKeyhole, LogOut, Mail, Menu, Paperclip, Plus, RefreshCw, Send, Settings2,
  ShieldCheck, Users, X,
} from 'lucide-react';
import {
  getGetAdminAssessmentQuestionsQueryKey,
  getGetAssessmentSessionQueryKey,
  getGetAssessmentSubmissionQueryKey,
  getGetAssessmentOverviewQueryKey,
  getListAssessmentSubmissionsQueryKey,
  getGetAssessmentInvitationSettingsQueryKey,
  useAdvanceAssessmentSession,
  useGetAdminAssessmentQuestions,
  useGetAssessmentConfig,
  useGetAssessmentInvitationSettings,
  useGetAssessmentOverview,
  useGetAssessmentSession,
  useGetAssessmentSubmission,
  useListAssessmentSubmissions,
  useBeginAssessmentQuestionnaire,
  useSaveAdminAssessmentQuestions,
  useSaveAssessmentAnswer,
  useSendCandidateDocuments,
  useSendAssessmentInvitation,
  useSaveAssessmentInvitationSettings,
  useSendBulkAssessmentInvitations,
  useStartAssessmentSession,
} from '@workspace/api-client-react';
import type { AssessmentInvitationInput, AssessmentQuestion, AssessmentRole, BulkAssessmentInvitationResult, CandidateDocumentsInput, StartAssessmentInput } from '@workspace/api-client-react';
import { Route, Switch, Link, Redirect, useLocation, useParams, Router as WouterRouter } from 'wouter';
import PrivateChat from '@/components/PrivateChat';
import NotFound from '@/pages/not-found';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});
const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
const clerkPubKey = publishableKeyFromHost(window.location.hostname, import.meta.env.VITE_CLERK_PUBLISHABLE_KEY);
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;
const TOKEN_STORAGE_KEY = 'ecoclean-preinterview-session';
const CHAT_TOKEN_STORAGE_KEY = 'ecoclean-preinterview-chat-access';

function stripBase(path: string) {
  return basePath && path.startsWith(basePath) ? path.slice(basePath.length) || '/' : path;
}

const appearance = {
  theme: shadcn,
  cssLayerName: 'clerk',
  options: {
    logoPlacement: 'inside' as const,
    logoLinkUrl: basePath || '/',
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: '#1d5039',
    colorForeground: '#f1eadb',
    colorMutedForeground: '#c1c0b4',
    colorDanger: '#c47760',
    colorBackground: '#222723',
    colorInput: '#191c19',
    colorInputForeground: '#f1eadb',
    colorNeutral: '#f1eadb',
    fontFamily: 'DM Sans, sans-serif',
    borderRadius: '0.8rem',
  },
  elements: {
    rootBox: 'w-full flex justify-center',
    cardBox: 'bg-[#222723] rounded-2xl w-[440px] max-w-full overflow-hidden border border-[#414941]',
    card: '!shadow-none !border-0 !bg-transparent !rounded-none',
    footer: '!shadow-none !border-0 !bg-transparent !rounded-none',
    headerTitle: 'text-[#f1eadb] font-bold',
    headerSubtitle: 'text-[#c1c0b4]',
    socialButtonsBlockButtonText: 'text-[#f1eadb]',
    formFieldLabel: 'text-[#e6dfd1]',
    footerActionLink: 'text-[#d6a08c]',
    footerActionText: 'text-[#c1c0b4]',
    dividerText: 'text-[#c1c0b4]',
    identityPreviewEditButton: 'text-[#d6a08c]',
    formFieldSuccessText: 'text-[#b8d0b2]',
    alertText: 'text-[#f0c6b6]',
    logoBox: 'mb-3',
    logoImage: 'max-h-9',
    socialButtonsBlockButton: 'border-[#4a5149] bg-[#2b332c]',
    formButtonPrimary: 'bg-[#1d5039] hover:bg-[#286044]',
    formFieldInput: 'border-[#4a5149] bg-[#191c19] text-[#f1eadb]',
    footerAction: 'border-0',
    dividerLine: 'bg-[#414941]',
    alert: 'bg-[#3c2925] border-[#885545]',
    otpCodeFieldInput: 'border-[#4a5149] bg-[#191c19]',
    formFieldRow: 'mb-4',
    main: 'gap-5',
  },
};

function Brand({ inverse = false }: { inverse?: boolean }) {
  return <Link href="/" className={`brand-lockup ${inverse ? 'brand-inverse' : ''}`} data-testid="link-home">
    <img className="brand-logo" src={`${basePath}/ecoclean-car-logo.png`} alt="Ecoclean Car" />
  </Link>;
}

function Button({ children, className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className={`button ${className}`} {...props}>{children}</button>;
}
function Eyebrow({ children }: { children: ReactNode }) { return <div className="eyebrow">{children}</div>; }
function ErrorPanel({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="error-panel" role="alert"><span>{message}</span>{retry && <button onClick={retry} className="text-link" data-testid="button-retry">Reintentar <RefreshCw size={14} /></button>}</div>;
}
function Skeleton({ className = '' }: { className?: string }) { return <div className={`skeleton rounded-xl ${className}`} aria-label="Cargando" />; }
function RoleName({ role }: { role: string }) { return role === 'shift_manager' ? 'Encargado/a de turno' : 'Trabajador/a de lavado'; }
function formatInvitationMessage(
  template: string,
  fullName: string,
  role: AssessmentRole,
  estimatedMinutes: number,
  assessmentUrl: string,
) {
  return template
    .replaceAll('{{nombre}}', fullName.trim())
    .replaceAll('{{cargo}}', role === 'shift_manager' ? 'Encargado/a de turno' : 'Trabajador/a de lavado')
    .replaceAll('{{minutos}}', `${estimatedMinutes} minutos`)
    .replaceAll('{{enlace}}', assessmentUrl)
    .replace(/Hola\s+,/g, 'Hola,');
}
function InvitationMessagePreview({ message }: { message: string }) {
  const parts = message.split(/(https?:\/\/[^\s]+)/g);
  return <p data-testid="text-invitation-body" style={{ whiteSpace: 'pre-line' }}>{parts.map((part, index) =>
    /^https?:\/\//.test(part)
      ? <a key={`${index}-${part}`} href={part} target="_blank" rel="noreferrer">{part}</a>
      : part,
  )}</p>;
}
function parseInvitationEmails(value: string) {
  return [...new Set(value.split(/[\s,;]+/).map((email) => email.trim().toLowerCase()).filter(Boolean))];
}
function formatNumber(value: number) { return new Intl.NumberFormat('es-CL').format(value); }
function dateLabel(date?: string | null) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(date));
}
function statusLabel(status: string) { return status === 'completed' ? 'Completada' : 'En curso'; }
function notificationLabel(status: string) {
  if (status === 'sent') return 'Correo enviado';
  if (status === 'sending') return 'Enviando correo';
  if (status === 'failed') return 'Error de envío';
  return 'Correo pendiente';
}

function Home() {
  const { data, isLoading, isError, refetch } = useGetAssessmentConfig();
  const [menuOpen, setMenuOpen] = useState(false);
  const roles = data?.roles ?? [];
  return <main className="public-shell">
    <header className="topbar"><Brand /><button className="mobile-menu" aria-label="Abrir o cerrar navegación" onClick={() => setMenuOpen(!menuOpen)}><Menu size={20} /></button>
      <nav className={menuOpen ? 'nav-open' : ''}><a href="#how-it-works">Cómo funciona</a><a href="#what-to-expect">Qué esperar</a><Link href="/admin" className="admin-link">Acceso administración <ArrowRight size={14} /></Link></nav>
    </header>
    <section className="hero paper-grid">
      <div className="hero-copy page-enter"><Eyebrow>Ecoclean Car · Trabaja con nosotros</Eyebrow>
        <h1>Un buen servicio<br />parte con <em>buenas personas.</em></h1>
        <p className="hero-lede">Una conversación breve para conocerte y saber cómo trabajas. Elige el cargo que te interesa y comienza cuando estés listo o lista.</p>
        <div className="hero-note"><span className="note-dot" />Tus respuestas se guardan a medida que avanzas. Una pregunta a la vez.</div>
      </div>
    </section>
    <section className="roles-section page-enter">
      <div className="section-heading"><div><Eyebrow>Elige tu camino</Eyebrow><h2>¿Qué cargo te interesa?</h2></div><p>En ambos cargos ayudarás a que cada visita<br className="desktop-only" /> sea una mejor experiencia.</p></div>
      {isError ? <ErrorPanel message="No pudimos cargar los cargos disponibles." retry={() => refetch()} /> : isLoading ? <div className="role-list"><Skeleton className="h-36" /><Skeleton className="h-36" /></div> : roles.length === 0 ?
        <div className="empty-state"><span className="empty-icon"><Users size={22} /></span><h3>Por ahora no hay cargos disponibles</h3><p>Vuelve a revisar pronto.</p></div> :
        <div className="role-list">{roles.map((role, index) => <Link href={`/apply/${role.id}`} className="role-option" key={role.id} data-testid={`link-role-${role.id}`}>
          <span className="role-number">0{index + 1}</span><span className="role-copy"><strong>{role.id === 'shift_manager' ? 'Encargado/a de turno' : 'Trabajador/a de lavado'}</strong><small>{formatNumber(role.estimatedMinutes)} min · {role.id === 'shift_manager' ? 'Lidera el equipo con atención' : 'Deja cada vehículo impecable'}</small></span>
          <span className="role-action">Postular <ArrowRight size={17} /></span>
        </Link>)}</div>}
    </section>
    <section className="principles" id="how-it-works">
      <div className="principle-intro"><Eyebrow>Un proceso claro</Eyebrow><h2>Responde con calma.<br /><em>Queremos saber cómo piensas.</em></h2><p>Valoramos una respuesta honesta más que una respuesta perfecta. Queremos conocer cómo enfrentas situaciones reales del trabajo.</p></div>
      <div className="principle-items">
        <article><span>01</span><div><h3>Elige un cargo</h3><p>Cuéntanos a qué puesto quieres postular y comparte algunos datos.</p></div></article>
        <article><span>02</span><div><h3>Responde a tu manera</h3><p>Verás una pregunta a la vez y tendrás un tiempo claro para responder.</p></div></article>
        <article><span>03</span><div><h3>Nos pondremos en contacto</h3><p>Nuestro equipo de selección revisará tus respuestas.</p></div></article>
      </div>
    </section>
    <section className="expect-section" id="what-to-expect"><div className="expect-label"><ShieldCheck size={18} /><Eyebrow>Antes de comenzar</Eyebrow></div>
      <div><h2>Tu información, protegida.<br />El proceso, simple.</h2><p>Usaremos tus datos y respuestas solo para evaluar tu postulación en Ecoclean Car. Puedes completar la evaluación desde un celular o computador; procura tener unos minutos sin interrupciones. No uses inteligencia artificial ni ayuda externa: queremos conocer tus respuestas personales.</p></div>
      <span className="expect-stamp">EC<br />—<br />2025</span>
    </section>
    <footer className="site-footer"><Brand inverse /><span>Cuidamos cada detalle, desde el primer saludo.</span><span>© Ecoclean Car</span></footer>
  </main>;
}

function HomeRedirect() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <div className="auth-loading"><Skeleton className="h-64 w-full max-w-3xl" /></div>;
  return isSignedIn ? <Redirect to="/admin" /> : <Home />;
}

type CandidateDetails = { fullName: string; email: string; phone: string; availability: string; salaryExpectation: string; consent: boolean };
const emptyDetails: CandidateDetails = { fullName: '', email: '', phone: '', availability: '', salaryExpectation: '', consent: false };
type CandidateDocuments = { recommendation: File | null; criminalRecord: File | null; additional: File[] };
type PendingAssessment = { token: string; name: string; documentsSent: boolean; stage: 'sending' | 'failed' | 'ready' | 'starting' };
const MAX_DOCUMENT_FILE_SIZE = 10 * 1024 * 1024;
const MAX_DOCUMENT_TOTAL_SIZE = 12 * 1024 * 1024;

function candidateDocumentFiles(documents: CandidateDocuments): File[] {
  return [documents.recommendation, documents.criminalRecord, ...documents.additional].filter((file): file is File => file !== null);
}

function ApplyPage() {
  const params = useParams<{ role: string }>();
  const role = params.role;
  const validRole: AssessmentRole = role === 'shift_manager' ? 'shift_manager' : 'worker';
  const { data: config, isLoading: configLoading } = useGetAssessmentConfig();
  const [details, setDetails] = useState<CandidateDetails>(emptyDetails);
  const [documents, setDocuments] = useState<CandidateDocuments>({ recommendation: null, criminalRecord: null, additional: [] });
  const [documentsConsent, setDocumentsConsent] = useState(false);
  const [token, setToken] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || 'null'); return saved?.role === validRole ? saved.token as string : ''; } catch { return ''; }
  });
  const [documentsSentForSession, setDocumentsSentForSession] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || 'null'); return saved?.role === validRole && saved?.documentsSent === true; } catch { return false; }
  });
  const [pendingSession, setPendingSession] = useState<PendingAssessment | null>(null);
  const [formError, setFormError] = useState('');
  const startSession = useStartAssessmentSession();
  const sendDocuments = useSendCandidateDocuments();
  const beginQuestionnaire = useBeginAssessmentQuestionnaire();
  const title = validRole === 'shift_manager' ? 'Encargado/a de turno' : 'Trabajador/a de lavado';
  const onChange = (key: keyof CandidateDetails, value: string | boolean) => setDetails((previous) => ({ ...previous, [key]: value }));
  const selectedFiles = candidateDocumentFiles(documents);
  const beginPendingAssessment = async (pending: PendingAssessment) => {
    setFormError('');
    setPendingSession({ ...pending, stage: 'starting' });
    try {
      await beginQuestionnaire.mutateAsync({ token: pending.token });
      localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify({
        token: pending.token,
        role: validRole,
        name: pending.name,
        documentsSent: pending.documentsSent,
      }));
      setDocumentsSentForSession(pending.documentsSent);
      setToken(pending.token);
      setPendingSession(null);
    } catch {
      setPendingSession({ ...pending, stage: 'ready' });
      setFormError('No pudimos iniciar el cronómetro. Tus datos ya están guardados; vuelve a intentar iniciar la evaluación.');
    }
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError('');
    if (pendingSession) {
      if (pendingSession.stage === 'ready') await beginPendingAssessment(pendingSession);
      return;
    }
    if (details.fullName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) { setFormError('Ingresa tu nombre y un correo electrónico válido para continuar.'); return; }
    if (!details.consent) { setFormError('Confirma que podemos usar estos datos para evaluar tu postulación.'); return; }
    if (!details.phone.trim()) { setFormError('Ingresa tu teléfono para continuar.'); return; }
    if (!details.availability.trim()) { setFormError('Indica tu disponibilidad para continuar.'); return; }
    if (selectedFiles.some((file) => !/\.(pdf|jpe?g|png)$/i.test(file.name))) { setFormError('Adjunta archivos PDF, JPG o PNG.'); return; }
    if (selectedFiles.some((file) => file.size === 0)) { setFormError('No puedes adjuntar archivos vacíos.'); return; }
    if (selectedFiles.some((file) => file.size > MAX_DOCUMENT_FILE_SIZE)) { setFormError('Cada archivo puede pesar hasta 10 MB.'); return; }
    if (!documents.recommendation) { setFormError('Adjunta tu carta de recomendación para continuar.'); return; }
    if (!documents.criminalRecord) { setFormError('Adjunta tu certificado de antecedentes para continuar.'); return; }
    if (selectedFiles.reduce((total, file) => total + file.size, 0) > MAX_DOCUMENT_TOTAL_SIZE) { setFormError('El tamaño total de los archivos no puede superar 12 MB.'); return; }
    if (documents.additional.length > 2) { setFormError('Puedes adjuntar hasta dos archivos adicionales.'); return; }
    if (!documentsConsent) { setFormError('Autoriza el envío por correo de la carta y el certificado para continuar.'); return; }

    const input: StartAssessmentInput = {
      ...details,
      fullName: details.fullName.trim(),
      email: details.email.trim(),
      role: validRole,
      documentsConsent: true,
    };
    try {
      const created = await startSession.mutateAsync({ data: input });
      localStorage.setItem(CHAT_TOKEN_STORAGE_KEY, JSON.stringify({ accessToken: created.chatAccessToken, name: input.fullName }));
      let pending: PendingAssessment = {
        token: created.session.token,
        name: input.fullName,
        documentsSent: false,
        stage: 'sending',
      };
      setPendingSession(pending);

      const documentInput: CandidateDocumentsInput = {
        recommendation: documents.recommendation,
        criminalRecord: documents.criminalRecord,
        additional: documents.additional,
      };
      try {
        await sendDocuments.mutateAsync({ token: created.session.token, data: documentInput });
        pending = { ...pending, documentsSent: true, stage: 'ready' };
        setPendingSession(pending);
      } catch {
        setPendingSession({ ...pending, stage: 'failed' });
        return;
      }

      await beginPendingAssessment(pending);
    } catch {
      // The mutation exposes the actionable error below.
    }
  };
  return <div className="candidate-shell">
    <header className="candidate-header"><Brand /><div className="privacy-chip"><ShieldCheck size={15} /> Postulación segura</div></header>
    {!token ? <main className="apply-layout page-enter">
      <aside className="apply-aside"><Eyebrow>Tu postulación</Eyebrow><h1>{title}</h1><p>Primero te pediremos tus datos y documentos obligatorios. Después responderás la evaluación, una pregunta a la vez.</p>
        <div className="aside-meta"><Clock3 size={16} /> Aproximadamente {formatNumber(config?.roles.find((item) => item.id === validRole)?.estimatedMinutes ?? 8)} min</div>
        <div className="aside-step"><span className="step-active">1</span><span>Tus datos</span><i /><span>2</span><span>Evaluación</span></div>
      </aside>
      <form className="candidate-form" onSubmit={submit}>
        <Eyebrow>01 / Tus datos</Eyebrow><h2>Partamos por conocerte.</h2><p className="form-intro">Con estos datos podremos contactarte sobre tu postulación.</p>
        <div className="field-grid">
          <label className="field field-wide">Nombre completo <span className="required">*</span><input data-testid="input-full-name" required autoComplete="name" disabled={!!pendingSession} value={details.fullName} onChange={(event) => onChange('fullName', event.target.value)} placeholder="Nombre y apellido" /></label>
          <label className="field field-wide">Correo electrónico <span className="required">*</span><input data-testid="input-email" required type="email" autoComplete="email" disabled={!!pendingSession} value={details.email} onChange={(event) => onChange('email', event.target.value)} placeholder="tu@correo.cl" /></label>
          <label className="field">Teléfono <span className="required">*</span><input data-testid="input-phone" required type="tel" autoComplete="tel" disabled={!!pendingSession} value={details.phone} onChange={(event) => onChange('phone', event.target.value)} placeholder="+56 9 1234 5678" /></label>
          <label className="field">Disponibilidad <span className="required">*</span><input data-testid="input-availability" required disabled={!!pendingSession} value={details.availability} onChange={(event) => onChange('availability', event.target.value)} placeholder="Días, horarios o fecha de inicio" /></label>
          <label className="field field-wide">Pretensión de renta líquida mensual <span className="required">*</span><input data-testid="input-salary" required disabled={!!pendingSession} value={details.salaryExpectation} onChange={(event) => onChange('salaryExpectation', event.target.value)} placeholder="Ej.: $xxx.xxx líquidos" /></label>
        </div>
        <section className="candidate-documents" aria-labelledby="candidate-documents-title">
          <div className="candidate-documents-heading"><Paperclip size={17} /><div><h3 id="candidate-documents-title">Documentos requeridos</h3><p>La carta de recomendación y el certificado de antecedentes son obligatorios. Se enviarán por correo al equipo de selección y no se guardarán en esta plataforma. PDF, JPG o PNG; hasta 10 MB por archivo y 12 MB en total. Los archivos adicionales son opcionales; puedes adjuntar hasta dos.</p></div></div>
          <div className="candidate-document-fields">
            <div className="candidate-document-field"><label className="field">Carta de recomendación <span className="required">*</span><input key={`recommendation-${documents.recommendation?.name ?? 'empty'}`} data-testid="input-document-recommendation" type="file" aria-required="true" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={!!pendingSession} onChange={(event) => { const recommendation = event.target.files?.[0] ?? null; setDocuments((previous) => ({ ...previous, recommendation })); setFormError(''); }} /></label>{documents.recommendation && <div className="selected-file-row"><span className="selected-file">{documents.recommendation.name}</span><button type="button" aria-label="Quitar carta de recomendación" data-testid="button-remove-recommendation" disabled={!!pendingSession} onClick={() => { setDocuments((previous) => ({ ...previous, recommendation: null })); setFormError(''); }}><X size={14} /> Quitar</button></div>}</div>
            <div className="candidate-document-field"><label className="field">Certificado de antecedentes <span className="required">*</span><input key={`criminal-${documents.criminalRecord?.name ?? 'empty'}`} data-testid="input-document-criminal-record" type="file" aria-required="true" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={!!pendingSession} onChange={(event) => { const criminalRecord = event.target.files?.[0] ?? null; setDocuments((previous) => ({ ...previous, criminalRecord })); setFormError(''); }} /></label>{documents.criminalRecord && <div className="selected-file-row"><span className="selected-file">{documents.criminalRecord.name}</span><button type="button" aria-label="Quitar certificado de antecedentes" data-testid="button-remove-criminal-record" disabled={!!pendingSession} onClick={() => { setDocuments((previous) => ({ ...previous, criminalRecord: null })); setFormError(''); }}><X size={14} /> Quitar</button></div>}</div>
            <div className="candidate-document-field field-wide"><label className="field">Otros documentos <span className="optional">Opcional · hasta 2 archivos</span><input data-testid="input-document-additional" type="file" multiple accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" disabled={!!pendingSession} onChange={(event) => { setDocuments((previous) => ({ ...previous, additional: Array.from(event.target.files ?? []) })); setFormError(''); }} /></label>{documents.additional.map((file, index) => <div className="selected-file-row" key={`${file.name}-${index}`}><span className="selected-file">{file.name}</span><button type="button" aria-label={`Quitar ${file.name}`} data-testid={`button-remove-additional-${index}`} disabled={!!pendingSession} onClick={() => { setDocuments((previous) => ({ ...previous, additional: previous.additional.filter((_, itemIndex) => itemIndex !== index) })); setFormError(''); }}><X size={14} /> Quitar</button></div>)}</div>
          </div>
          <label className="consent document-consent"><input type="checkbox" data-testid="input-document-consent" checked={documentsConsent} disabled={!!pendingSession} onChange={(event) => setDocumentsConsent(event.target.checked)} /><span>Autorizo a Ecoclean Car a enviar por correo la carta de recomendación y el certificado de antecedentes al equipo de selección. <span className="required">*</span></span></label>
        </section>
        <label className="consent"><input type="checkbox" data-testid="input-consent" checked={details.consent} disabled={!!pendingSession} onChange={(event) => onChange('consent', event.target.checked)} /><span>Autorizo a Ecoclean Car a usar mis datos y respuestas para evaluar mi postulación. Confirmo que responderé personalmente, sin IA ni ayuda externa.</span></label>
        {formError && <p className="inline-error" role="alert">{formError}</p>}
        {startSession.isError && <ErrorPanel message="No pudimos iniciar la evaluación. Inténtalo nuevamente." />}
        <div className="form-footer"><span><ShieldCheck size={15} /> Los datos y documentos solo se comparten con selección.</span>
          {!pendingSession ? <Button type="submit" disabled={startSession.isPending || sendDocuments.isPending || beginQuestionnaire.isPending || configLoading} data-testid="button-start-assessment">{startSession.isPending ? 'Preparando…' : sendDocuments.isPending ? 'Enviando documentos…' : beginQuestionnaire.isPending ? 'Iniciando cronómetro…' : 'Enviar documentos y comenzar'} <ArrowRight size={16} /></Button> :
            <div className={`document-flow-status ${pendingSession.stage === 'failed' ? 'failed' : ''}`} role={pendingSession.stage === 'failed' ? 'alert' : 'status'} data-testid="status-document-delivery">
              <span>{pendingSession.stage === 'sending' ? 'Enviando documentos por correo…' : pendingSession.stage === 'starting' ? 'Iniciando el cronómetro…' : pendingSession.stage === 'failed' ? 'No se confirmó el envío. La evaluación no comenzará. Comunícate con el equipo de selección para resolverlo.' : 'Documentos enviados. La evaluación está lista para comenzar.'}</span>
              {pendingSession.stage === 'ready' && <Button type="button" onClick={() => void beginPendingAssessment(pendingSession)} disabled={beginQuestionnaire.isPending} data-testid="button-begin-assessment">Iniciar evaluación</Button>}
            </div>}
        </div>
      </form>
    </main> : <CandidateSession token={token} role={validRole} documentsSent={documentsSentForSession} />}
    <footer className="candidate-footer">ECOCLEAN CAR <span>·</span> POSTULACIONES</footer>
  </div>;
}

function CandidateSession({ token, role, documentsSent = false }: { token: string; role: AssessmentRole; documentsSent?: boolean }) {
  const sessionQuery = useGetAssessmentSession(token, { query: { queryKey: getGetAssessmentSessionQueryKey(token), enabled: !!token, refetchOnWindowFocus: true } });
  const session = sessionQuery.data;
  const [answer, setAnswer] = useState('');
  const [candidateName] = useState(() => {
    try { return JSON.parse(localStorage.getItem(TOKEN_STORAGE_KEY) || '{}').name || ''; } catch { return ''; }
  });
  const [chatAccessToken] = useState(() => {
    try { return JSON.parse(localStorage.getItem(CHAT_TOKEN_STORAGE_KEY) || '{}').accessToken || ''; } catch { return ''; }
  });
  const [tick, setTick] = useState(Date.now());
  const [advanceError, setAdvanceError] = useState('');
  const queryClient = useQueryClient();
  const saveAnswer = useSaveAssessmentAnswer();
  const saveAnswerMutate = saveAnswer.mutate;
  const saveAnswerRef = useRef(saveAnswerMutate);
  saveAnswerRef.current = saveAnswerMutate;
  const advance = useAdvanceAssessmentSession();
  const initialized = useRef<string | null>(null);
  const lastSent = useRef('');
  const advancing = useRef(false);
  useEffect(() => { const handle = window.setInterval(() => setTick(Date.now()), 500); return () => window.clearInterval(handle); }, []);
  useEffect(() => {
    if (session && initialized.current !== `${token}:${session.currentQuestionIndex}`) {
      initialized.current = `${token}:${session.currentQuestionIndex}`;
      setAnswer(session.answer ?? '');
      lastSent.current = session.answer ?? '';
      advancing.current = false;
    }
  }, [session, token]);
  const deadlineMs = session?.deadlineAt ? new Date(session.deadlineAt).getTime() : 0;
  const serverBase = session?.serverNow ? new Date(session.serverNow).getTime() : Date.now();
  const left = session?.deadlineAt ? Math.max(0, Math.ceil((deadlineMs - serverBase - Math.max(0, tick - (sessionQuery.dataUpdatedAt || tick))) / 1000)) : 0;
  const currentId = session?.question?.id;
  useEffect(() => {
    if (!session || session.status !== 'in_progress' || !currentId || initialized.current !== `${token}:${session.currentQuestionIndex}`) return;
    if (answer === lastSent.current || answer.length > 8000) return;
    const timer = window.setTimeout(() => {
      saveAnswerRef.current({ token, data: { questionId: currentId, answer } }, {
        onSuccess: (result) => { lastSent.current = result.answer; },
      });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [answer, currentId, session?.currentQuestionIndex, session?.status, token]);
  const goNext = () => {
    if (!session?.question || advancing.current) return;
    if (left > 0 && !window.confirm('¿Quieres guardar esta respuesta y avanzar ahora? No podrás volver a esta pregunta.')) return;
    setAdvanceError('');
    advancing.current = true;
    advance.mutate({ token, data: { questionId: session.question.id, answer: answer.slice(0, 8000) } }, {
      onSuccess: (next) => {
        queryClient.setQueryData(getGetAssessmentSessionQueryKey(token), next);
        initialized.current = null;
        if (next.status === 'completed') localStorage.removeItem(TOKEN_STORAGE_KEY);
      },
      onError: () => {
        advancing.current = false;
      setAdvanceError('Estamos verificando el tiempo oficial. Tu respuesta está guardada; inténtalo de nuevo en un momento.');
        sessionQuery.refetch();
      },
    });
  };
  useEffect(() => {
    if (session?.status === 'in_progress' && left <= 0 && session.deadlineAt && !advancing.current) goNext();
  }, [left, session]);
  if (sessionQuery.isLoading) return <main className="session-wrap"><Skeleton className="h-[420px]" /></main>;
  if (sessionQuery.isError || !session) return <main className="session-wrap"><ErrorPanel message="No pudimos recuperar tu evaluación." retry={() => sessionQuery.refetch()} /><Button onClick={() => { localStorage.removeItem(TOKEN_STORAGE_KEY); window.location.reload(); }}>Comenzar de nuevo</Button></main>;
  if (session.status === 'completed') {
    const shareUrl = chatAccessToken ? `${window.location.origin}${basePath}/chat?accessToken=${encodeURIComponent(chatAccessToken)}` : '';
    return <main className="completion-card page-enter completion-chat-card"><span className="completion-icon"><Check size={28} /></span><Eyebrow>Evaluación completada</Eyebrow><h1>Gracias{candidateName ? `, ${candidateName}` : ''}.</h1><p>Tus respuestas quedaron registradas para revisión por el equipo de selección de Ecoclean Car. Si te seleccionan, el equipo podrá habilitar una conversación privada desde esta plataforma.</p><div className="completion-rule" /><p className="small-muted">{documentsSent ? 'Los documentos adjuntos ya fueron enviados al equipo de selección.' : 'Si te solicitaron documentos, puedes enviarlos a contacto.ecocleancar@gmail.com.'}</p>
      {chatAccessToken ? <><PrivateChat mode="candidate" accessToken={chatAccessToken} shareUrl={shareUrl} /><Link href={`/chat?accessToken=${encodeURIComponent(chatAccessToken)}`} className="text-link completion-chat-link" data-testid="link-open-chat">Ver estado de la conversación <ArrowRight size={15} /></Link></> : <div className="error-panel" role="alert" data-testid="error-missing-chat-token">No pudimos recuperar el acceso a la conversación en este dispositivo.</div>}
      <Link href="/" className="text-link">Volver a Ecoclean Car <ArrowRight size={15} /></Link></main>;
  }
  const question = session.question;
  if (!question) return <main className="session-wrap"><ErrorPanel message="Esta evaluación no tiene una pregunta activa." retry={() => sessionQuery.refetch()} /></main>;
  const minutes = Math.floor(left / 60).toString().padStart(2, '0');
  const seconds = (left % 60).toString().padStart(2, '0');
  const progress = Math.min(100, ((session.currentQuestionIndex + 1) / Math.max(session.totalQuestions, 1)) * 100);
  return <main className="session-wrap page-enter">
    <div className="session-topline"><div><Eyebrow>Evaluación · <RoleName role={role} /></Eyebrow><h1>Vas bien. Sigue a tu ritmo.</h1></div><div className={`timer ${left < 30 ? 'timer-warn' : ''}`} aria-live="polite" aria-label={`Tiempo restante: ${minutes} minutos y ${seconds} segundos`}><Clock3 size={16} /><span>{minutes}:{seconds}</span><small>restantes</small></div></div>
    {documentsSent && <div className="documents-sent-notice" role="status" data-testid="status-documents-sent"><CheckCircle2 size={15} /> Tus documentos se enviaron al equipo de selección.</div>}
    <div className="progress-wrap"><div className="progress-label"><span>Pregunta {formatNumber(session.currentQuestionIndex + 1)} de {formatNumber(session.totalQuestions)}</span><span>{formatNumber(Math.round(progress))}% completado</span></div><div className="progress-track" role="progressbar" aria-label="Avance de la evaluación" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progress}%` }} /></div></div>
    <article className="question-card"><div className="question-heading"><span className="question-number">{String(session.currentQuestionIndex + 1).padStart(2, '0')}</span><div><Eyebrow>Tómate un momento para pensar</Eyebrow><h2>{question.title}</h2></div></div>
      <p className="question-prompt">{question.prompt}</p>
      <label className="field answer-field">Tu respuesta<textarea data-testid="input-answer" maxLength={8000} value={answer} onChange={(event) => setAnswer(event.target.value)} placeholder="Escribe tu respuesta aquí. No hay una única respuesta correcta." /><span className="answer-count">{new Intl.NumberFormat('es-CL').format(answer.length)} / 8.000 caracteres</span></label>
      {advanceError && <p className="inline-error" role="alert">{advanceError}</p>}
      <div className="question-footer"><span className="save-status"><span className={saveAnswer.isPending ? 'saving-dot' : 'saved-dot'} />{saveAnswer.isPending ? 'Guardando respuesta…' : 'Tu respuesta se guarda automáticamente'}</span>
        <Button disabled={advance.isPending} onClick={goNext} data-testid="button-next-question">{advance.isPending ? 'Guardando…' : left > 0 ? session.currentQuestionIndex + 1 === session.totalQuestions ? `Finalizar ahora · ${minutes}:${seconds}` : `Siguiente ahora · ${minutes}:${seconds}` : session.currentQuestionIndex + 1 === session.totalQuestions ? 'Finalizar evaluación' : 'Siguiente pregunta'} <ArrowRight size={16} /></Button>
      </div>
    </article>
    <div className="session-footnote"><ShieldCheck size={15} /> Al terminar el tiempo, avanzarás automáticamente. También puedes avanzar antes; al continuar, no podrás volver a esta pregunta.</div>
  </main>;
}

function CandidateChatPage() {
  const [accessToken] = useState(() => {
    const fromLink = new URLSearchParams(window.location.search).get('accessToken') || '';
    if (fromLink) {
      try {
        const previous = JSON.parse(localStorage.getItem(CHAT_TOKEN_STORAGE_KEY) || '{}');
        localStorage.setItem(CHAT_TOKEN_STORAGE_KEY, JSON.stringify({ ...previous, accessToken: fromLink }));
      } catch {
        localStorage.setItem(CHAT_TOKEN_STORAGE_KEY, JSON.stringify({ accessToken: fromLink }));
      }
      return fromLink;
    }
    try { return JSON.parse(localStorage.getItem(CHAT_TOKEN_STORAGE_KEY) || '{}').accessToken || ''; } catch { return ''; }
  });
  const shareUrl = accessToken ? `${window.location.origin}${basePath}/chat?accessToken=${encodeURIComponent(accessToken)}` : '';
  return <div className="candidate-shell chat-page-shell">
    <header className="candidate-header"><Brand /><div className="privacy-chip"><ShieldCheck size={15} /> Conversación privada</div></header>
    <main className="chat-page-content page-enter">
      <Link href="/" className="back-link" data-testid="link-chat-home"><ArrowLeft size={16} /> Volver a Ecoclean Car</Link>
       <div className="chat-page-intro"><Eyebrow>Ecoclean Car · Postulación</Eyebrow><h1>Un canal directo con selección.</h1><p>Si Ecoclean Car te selecciona y habilita la conversación, podrás usar este enlace para comunicarte en privado con el equipo.</p></div>
      {accessToken ? <PrivateChat mode="candidate" accessToken={accessToken} shareUrl={shareUrl} /> : <div className="chat-access-empty" data-testid="empty-chat-access"><span><LockKeyhole size={21} /></span><h2>Necesitamos tu enlace de conversación</h2><p>Abre el enlace que recibiste al completar tu evaluación. Si estás en el mismo dispositivo, también puedes recuperar la conversación guardada aquí.</p></div>}
    </main>
    <footer className="candidate-footer">ECOCLEAN CAR <span>·</span> CONVERSACIÓN PRIVADA</footer>
  </div>;
}

function AdminGuard({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <div className="auth-loading"><Skeleton className="h-64 w-full max-w-3xl" /></div>;
  if (!isSignedIn) return <Redirect to="/sign-in" />;
  return <AdminLayout>{children}</AdminLayout>;
}

function AdminLayout({ children }: { children: ReactNode }) {
  const { user } = useUser();
  const { signOut } = useClerk();
  const [menuOpen, setMenuOpen] = useState(false);
  return <div className="admin-shell">
    <aside className={`admin-sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
      <Brand inverse />
      <div className="sidebar-caption eyebrow">Espacio de selección</div>
      <nav className="sidebar-nav">
        <Link href="/admin" className="side-link"><FileText size={17} /> Resumen</Link>
        <Link href="/admin/invitations" className="side-link"><Mail size={17} /> Enviar invitación</Link>
        <Link href="/admin/questions" className="side-link"><Settings2 size={17} /> Preguntas</Link>
      </nav>
      <div className="sidebar-bottom"><div className="owner-badge"><span>{user?.firstName?.slice(0, 1) || 'E'}</span><div><strong>{user?.fullName || 'Administración Ecoclean'}</strong><small>Acceso de administración</small></div></div><button className="logout-button" onClick={() => signOut({ redirectUrl: basePath || '/' })} data-testid="button-sign-out"><LogOut size={16} /> Cerrar sesión</button></div>
    </aside>
    <div className="admin-main"><header className="admin-topbar"><button className="mobile-menu admin-mobile-menu" aria-label="Abrir menú" onClick={() => setMenuOpen(!menuOpen)}><Menu size={20} /></button><Link href="/" className="crumb-link">Ecoclean Car</Link><ChevronRight size={14} /><span>Panel privado de selección</span><span className="private-mark"><ShieldCheck size={15} /> PRIVADO</span></header>{children}</div>
  </div>;
}

function AdminHome() {
  const overview = useGetAssessmentOverview({ query: { queryKey: getGetAssessmentOverviewQueryKey() } });
  const submissionsQuery = useListAssessmentSubmissions({ query: { queryKey: getListAssessmentSubmissionsQueryKey() } });
  const rows = submissionsQuery.data?.submissions ?? overview.data?.recentSubmissions ?? [];
  return <main className="admin-content page-enter"><div className="admin-heading"><div><Eyebrow>Selección / resumen</Eyebrow><h1>Resumen de evaluaciones</h1><p>Revisa el avance de las postulaciones y las respuestas recibidas.</p></div><div className="admin-heading-actions"><Link href="/admin/invitations" className="button"><Mail size={16} /> Enviar invitación</Link><Link href="/admin/questions" className="button button-secondary"><Settings2 size={16} /> Administrar preguntas</Link></div></div>
    {overview.isError && <ErrorPanel message="No pudimos cargar el resumen de evaluaciones." retry={() => overview.refetch()} />}
    <section className="stat-grid">
      {[['Postulaciones recibidas', overview.data?.totalSubmissions, 'Todas las personas postulantes'], ['Completadas', overview.data?.completedSubmissions, 'Listas para revisar'], ['En curso', overview.data?.inProgressSubmissions, 'En evaluación']].map(([label, value, detail], index) =>
        <article className={`stat-card stat-${index}`} key={String(label)}><span>{String(label)}</span>{overview.isLoading ? <Skeleton className="h-10 w-20" /> : <strong>{typeof value === 'number' ? formatNumber(value) : '—'}</strong>}<small>{String(detail)}</small></article>)}
    </section>
    <section className="submission-section"><div className="table-heading"><div><Eyebrow>Actividad de postulaciones</Eyebrow><h2>Postulaciones</h2></div><span className="count-pill">{submissionsQuery.isLoading ? '…' : `${new Intl.NumberFormat('es-CL').format(rows.length)} en total`}</span></div>
      {submissionsQuery.isError && <ErrorPanel message="No pudimos cargar las postulaciones." retry={() => submissionsQuery.refetch()} />}
      {submissionsQuery.isLoading ? <div className="table-skeleton"><Skeleton className="h-12" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div> : rows.length === 0 ?
        <div className="empty-table"><span className="empty-icon"><Users size={22} /></span><h3>Aún no hay postulaciones</h3><p>Las nuevas postulaciones aparecerán aquí cuando lleguen.</p></div> :
        <div className="submission-table-wrap"><table className="submission-table"><thead><tr><th>Postulante</th><th>Cargo</th><th>Estado</th><th>Fecha de ingreso</th><th>Respuestas</th><th><span className="sr-only">Revisar postulación</span></th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}>
           <td><strong>{row.fullName}</strong><small>{row.email}</small></td><td><RoleName role={row.role} /></td><td><span className={`status-pill ${row.status}`}><i />{statusLabel(row.status)}</span><small>{notificationLabel(row.notificationStatus)}</small></td><td>{dateLabel(row.createdAt)}</td><td>{new Intl.NumberFormat('es-CL').format(row.answerCount)}</td><td><Link href={`/admin/submissions/${row.id}`} className="review-link" data-testid={`link-review-${row.id}`}>Revisar <ArrowRight size={14} /></Link></td>
        </tr>)}</tbody></table></div>}
    </section>
    <section className="admin-footer-note"><ShieldCheck size={16} /><span>La información de postulantes solo está disponible para administradores con sesión iniciada.</span></section>
  </main>;
}

function InvitationPage() {
  const assessmentConfig = useGetAssessmentConfig();
  const invitationSettings = useGetAssessmentInvitationSettings({
    query: { queryKey: getGetAssessmentInvitationSettingsQueryKey() },
  });
  const saveInvitationSettings = useSaveAssessmentInvitationSettings();
  const sendInvitation = useSendAssessmentInvitation();
  const sendBulkInvitations = useSendBulkAssessmentInvitations();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<AssessmentInvitationInput>({
    email: '',
    fullName: '',
    role: 'worker',
  });
  const [reviewing, setReviewing] = useState(false);
  const [sentTo, setSentTo] = useState('');
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkEmails, setBulkEmails] = useState('');
  const [bulkResult, setBulkResult] = useState<BulkAssessmentInvitationResult | null>(null);
  const [invitationFormError, setInvitationFormError] = useState('');
  const [messageTemplate, setMessageTemplate] = useState('');
  const [messageSavedStamp, setMessageSavedStamp] = useState('');
  useEffect(() => {
    if (invitationSettings.data) setMessageTemplate(invitationSettings.data.messageTemplate);
  }, [invitationSettings.data?.messageTemplate]);
  const messageNeedsSave = messageTemplate !== invitationSettings.data?.messageTemplate;
  const recipientEmails = parseInvitationEmails(bulkEmails);
  const invalidBulkEmail = recipientEmails.some((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  const estimatedMinutes = assessmentConfig.data?.roles.find((item) => item.id === form.role)?.estimatedMinutes ?? 0;
  const assessmentUrl = `${window.location.origin}${basePath}/apply/${form.role}`;
  const personalizedMessage = formatInvitationMessage(
    messageTemplate,
    bulkMode ? '' : form.fullName ?? '',
    form.role,
    estimatedMinutes,
    assessmentUrl,
  );

  const saveMessageTemplate = () => {
    saveInvitationSettings.mutate(
      { data: { messageTemplate } },
      {
        onSuccess: (result) => {
          queryClient.setQueryData(getGetAssessmentInvitationSettingsQueryKey(), result);
          setMessageSavedStamp(new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }));
        },
      },
    );
  };
  const review = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (messageNeedsSave || !invitationSettings.data) return;
    setInvitationFormError('');
    if (bulkMode) {
      if (recipientEmails.length === 0) {
        setInvitationFormError('Ingresa al menos un correo electrónico.');
        return;
      }
      if (invalidBulkEmail) {
        setInvitationFormError('Revisa el formato de los correos electrónicos.');
        return;
      }
      if (recipientEmails.length > 25) {
        setInvitationFormError('Puedes enviar hasta 25 invitaciones en cada lote.');
        return;
      }
    }
    sendInvitation.reset();
    sendBulkInvitations.reset();
    setSentTo('');
    setBulkResult(null);
    setReviewing(true);
  };
  const send = () => {
    if (messageNeedsSave || !invitationSettings.data) return;
    if (bulkMode) {
      sendBulkInvitations.mutate(
        { data: { emails: recipientEmails, role: form.role } },
        {
          onSuccess: (result) => {
            setBulkResult(result);
            setReviewing(false);
            setBulkEmails('');
          },
        },
      );
      return;
    }
    sendInvitation.mutate(
      { data: { ...form, email: form.email.trim(), fullName: form.fullName?.trim() || undefined } },
      {
        onSuccess: (result) => {
          setSentTo(result.recipient);
          setReviewing(false);
          setForm({ email: '', fullName: '', role: 'worker' });
        },
      },
    );
  };

  return <main className="admin-content page-enter">
    <div className="admin-heading">
      <div><Eyebrow>Selección / postulaciones</Eyebrow><h1>Enviar invitación</h1><p>Envía el enlace de preentrevista a una o varias personas.</p></div>
      <Link href="/admin" className="button button-secondary"><ArrowLeft size={16} /> Volver al resumen</Link>
    </div>
    {sentTo && <div className="invitation-success" role="status"><CheckCircle2 size={18} /><span>Invitación enviada a <strong>{sentTo}</strong>.</span></div>}
    {bulkResult && <div className={`invitation-success ${bulkResult.failedCount ? 'invitation-partial' : ''}`} role="status" data-testid="status-bulk-invitation-results">
      <CheckCircle2 size={18} />
      <div><span>Enviadas: <strong>{bulkResult.sentCount}</strong> · No enviadas: <strong>{bulkResult.failedCount}</strong>.</span>
        {bulkResult.failedCount > 0 && <ul>{bulkResult.results.filter((result) => result.status === 'failed').map((result) => <li key={result.email}>{result.email}</li>)}</ul>}
      </div>
    </div>}
    {sendInvitation.isError && <ErrorPanel message="No pudimos confirmar el envío. Revisa la conexión de Gmail antes de volver a intentarlo." />}
    {sendBulkInvitations.isError && <ErrorPanel message="No pudimos procesar el lote de invitaciones. Revisa la conexión de Gmail e inténtalo nuevamente." />}
    {assessmentConfig.isError && <ErrorPanel message="No pudimos cargar la duración de las evaluaciones." retry={() => assessmentConfig.refetch()} />}
    {invitationSettings.isError && <ErrorPanel message="No pudimos cargar el texto de bienvenida." retry={() => invitationSettings.refetch()} />}
    {!reviewing && invitationSettings.data && <section className="question-card invitation-card invitation-message-editor">
      <Eyebrow>Mensaje para postulantes</Eyebrow>
      <h2>Texto completo del correo</h2>
      <p className="form-intro">Este cuerpo se usará en invitaciones individuales y por lote, para ambos cargos. Variables disponibles: <code>{'{{nombre}}'}</code>, <code>{'{{cargo}}'}</code>, <code>{'{{minutos}}'}</code> y <code>{'{{enlace}}'}</code>. En el envío por lote, el nombre queda vacío.</p>
      <label className="field">Mensaje de invitación
        <textarea data-testid="input-invitation-message" rows={12} maxLength={3000} value={messageTemplate} onChange={(event) => setMessageTemplate(event.target.value)} />
      </label>
      {saveInvitationSettings.isError && <ErrorPanel message="No pudimos guardar el texto de bienvenida." />}
      <div className="form-footer">
        <span>{messageNeedsSave ? 'Guarda el texto antes de revisar o enviar una invitación.' : messageSavedStamp ? `Guardado a las ${messageSavedStamp}` : 'El mensaje actual se usará en las próximas invitaciones.'}</span>
        <Button type="button" onClick={saveMessageTemplate} disabled={!messageNeedsSave || saveInvitationSettings.isPending || !messageTemplate.trim()} data-testid="button-save-invitation-message">{saveInvitationSettings.isPending ? 'Guardando…' : <><Check size={16} /> Guardar mensaje</>}</Button>
      </div>
    </section>}
    {!reviewing ? <section className="question-card invitation-card">
      <Eyebrow>01 / Destinatario y cargo</Eyebrow>
      <h2>¿A quién quieres invitar?</h2>
      <p className="form-intro">El correo no se envía hasta que revises y confirmes la invitación en el siguiente paso.</p>
      <form className="invitation-form" onSubmit={review}>
        <div className="role-switch invitation-mode" role="group" aria-label="Cantidad de destinatarios">
          <button type="button" className={!bulkMode ? 'selected' : ''} aria-pressed={!bulkMode} data-testid="button-invite-single" onClick={() => { setBulkMode(false); setInvitationFormError(''); }}>Una persona</button>
          <button type="button" className={bulkMode ? 'selected' : ''} aria-pressed={bulkMode} data-testid="button-invite-bulk" onClick={() => { setBulkMode(true); setInvitationFormError(''); }}>Varias personas</button>
        </div>
        {!bulkMode && <label className="field">Nombre <span className="optional">Opcional</span>
          <input autoComplete="name" maxLength={160} value={form.fullName ?? ''} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} placeholder="Nombre de la persona" />
        </label>}
        {!bulkMode ? <label className="field">Correo electrónico <span className="required">*</span>
          <input required type="email" autoComplete="email" maxLength={320} value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} placeholder="nombre@correo.cl" />
        </label> : <label className="field">Correos electrónicos <span className="required">*</span>
          <textarea data-testid="input-bulk-invitation-emails" rows={6} value={bulkEmails} onChange={(event) => { setBulkEmails(event.target.value); setInvitationFormError(''); }} placeholder="persona1@correo.cl, persona2@correo.cl" />
          <small>Un correo por línea, hasta 25 personas. Cada postulante recibe un correo separado y no ve las otras direcciones.</small>
        </label>}
        <label className="field">Cargo <span className="required">*</span>
          <select value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as AssessmentRole }))}>
            <option value="worker">Trabajador/a de lavado</option>
            <option value="shift_manager">Encargado/a de turno</option>
          </select>
        </label>
        <div className="form-footer">
          <span><Mail size={15} /> Se enviará desde el Gmail conectado a Ecoclean Car.</span>
          <Button type="submit" disabled={assessmentConfig.isLoading || invitationSettings.isLoading || saveInvitationSettings.isPending || messageNeedsSave || !estimatedMinutes}><span>Revisar invitación</span><ArrowRight size={16} /></Button>
        </div>
        {invitationFormError && <p className="inline-error" role="alert" data-testid="status-bulk-invitation-error">{invitationFormError}</p>}
      </form>
    </section> : <section className="question-card invitation-card">
      <Eyebrow>02 / Revisión del mensaje</Eyebrow>
      <h2>Confirma la invitación</h2>
      <div className="invitation-summary">
        <div><span>Para</span><strong>{bulkMode ? `${recipientEmails.length} postulantes` : form.email}</strong></div>
        <div><span>Cargo</span><strong><RoleName role={form.role} /></strong></div>
        <div><span>Duración estimada</span><strong>{estimatedMinutes} minutos</strong></div>
      </div>
      {bulkMode && <div className="invitation-bulk-recipients"><strong>Destinatarios</strong><ul>{recipientEmails.map((email) => <li key={email}>{email}</li>)}</ul></div>}
      <article className="invitation-preview">
        <p><strong>Asunto:</strong> Gracias por tu interés en Ecoclean Car · Invitación a preentrevista</p>
        <InvitationMessagePreview message={personalizedMessage} />
      </article>
      <div className="form-footer invitation-actions">
        <Button type="button" className="button-secondary" onClick={() => { setReviewing(false); sendInvitation.reset(); }}>Editar datos</Button>
        <Button type="button" disabled={sendInvitation.isPending || sendBulkInvitations.isPending || messageNeedsSave} onClick={send}>{sendInvitation.isPending || sendBulkInvitations.isPending ? 'Enviando…' : <><Send size={16} /> {bulkMode ? `Enviar a ${recipientEmails.length} personas` : 'Confirmar y enviar'}</>}</Button>
      </div>
    </section>}
    {import.meta.env.DEV && <div className="invitation-dev-warning" role="note"><Mail size={16} /><span>Estás en la vista previa de desarrollo. Si envías ahora, el correo será real y el enlace apuntará a esta vista previa. Para invitar postulantes, publica la app y envía la invitación desde el sitio publicado.</span></div>}
    <div className="admin-footer-note"><ShieldCheck size={16} /><span>El mensaje solo se envía después de confirmar el correo, el cargo y el enlace mostrados aquí.</span></div>
  </main>;
}

function QuestionsPage() {
  const questionsQuery = useGetAdminAssessmentQuestions({ query: { queryKey: getGetAdminAssessmentQuestionsQueryKey() } });
  const saveQuestions = useSaveAdminAssessmentQuestions();
  const queryClient = useQueryClient();
  const [role, setRole] = useState<AssessmentRole>('worker');
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [savedStamp, setSavedStamp] = useState('');
  useEffect(() => {
    if (questionsQuery.data) setQuestions(questionsQuery.data.questions.filter((item) => item.role === role && item.id !== `${role}-salary`).sort((a, b) => a.position - b.position));
  }, [questionsQuery.data, role]);
  const updateQuestion = (id: string, key: keyof AssessmentQuestion, value: string | number | boolean) => setQuestions((list) => list.map((item) => item.id === id ? { ...item, [key]: value } : item));
  const addQuestion = () => setQuestions((list) => [...list, { id: `new-${Date.now()}`, role, title: '', prompt: '', timeLimitSeconds: 120, position: list.length + 1, active: true }]);
  const move = (index: number, offset: number) => {
    const target = index + offset; if (target < 0 || target >= questions.length) return;
    const copy = [...questions]; [copy[index], copy[target]] = [copy[target], copy[index]];
    setQuestions(copy.map((question, i) => ({ ...question, position: i + 1 })));
  };
  const save = () => {
    const items = questions.map((item, index) => ({ ...item, position: index + 1 }));
    saveQuestions.mutate({ data: { role, questions: items } }, {
      onSuccess: (result) => { queryClient.setQueryData(getGetAdminAssessmentQuestionsQueryKey(), result); setSavedStamp(new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })); },
    });
  };
  return <main className="admin-content page-enter"><div className="admin-heading"><div><Eyebrow>Selección / configuración</Eyebrow><h1>Biblioteca de preguntas</h1><p>Define el contenido y los tiempos de cada evaluación.</p></div><Button onClick={save} disabled={saveQuestions.isPending || questionsQuery.isLoading} data-testid="button-save-questions">{saveQuestions.isPending ? 'Guardando…' : <><Check size={16} /> Guardar cambios</>}</Button></div>
    <div className="question-toolbar"><div className="role-switch" role="tablist" aria-label="Cargo de la evaluación">{(['worker', 'shift_manager'] as AssessmentRole[]).map((item) => <button key={item} onClick={() => setRole(item)} role="tab" aria-selected={role === item} className={role === item ? 'selected' : ''} data-testid={`tab-${item}`}><RoleName role={item} /></button>)}</div><div className="editor-meta"><span><Clock3 size={15} /> Tiempo por pregunta</span>{savedStamp && <span className="saved-label"><CheckCircle2 size={14} /> Guardado a las {savedStamp}</span>}</div></div>
    {questionsQuery.isError && <ErrorPanel message="No pudimos cargar la biblioteca de preguntas." retry={() => questionsQuery.refetch()} />}
    {saveQuestions.isError && <ErrorPanel message="No se guardaron los cambios. Inténtalo nuevamente." />}
    {questionsQuery.isLoading ? <div className="question-editor-list"><Skeleton className="h-48" /><Skeleton className="h-48" /></div> : questions.length === 0 ? <div className="empty-table"><span className="empty-icon"><FileText size={22} /></span><h3>Este cargo aún no tiene preguntas</h3><p>Agrega una pregunta para comenzar a configurar la evaluación.</p><Button onClick={addQuestion}><Plus size={16} /> Agregar pregunta</Button></div> :
      <div className="question-editor-list">{questions.map((question, index) => <article className={`editor-card ${!question.active ? 'editor-inactive' : ''}`} key={question.id}>
        <div className="editor-card-top"><div className="editor-order"><span>{String(index + 1).padStart(2, '0')}</span><span className={`active-tag ${question.active ? 'on' : ''}`}>{question.active ? 'Activa' : 'Oculta'}</span></div><div className="editor-actions"><button aria-label="Mover pregunta hacia arriba" title="Mover pregunta hacia arriba" onClick={() => move(index, -1)} disabled={index === 0} data-testid={`button-move-up-${question.id}`}><ArrowUp size={16} /></button><button aria-label="Mover pregunta hacia abajo" title="Mover pregunta hacia abajo" onClick={() => move(index, 1)} disabled={index === questions.length - 1} data-testid={`button-move-down-${question.id}`}><ArrowDown size={16} /></button><button aria-label={question.active ? 'Ocultar pregunta' : 'Activar pregunta'} title={question.active ? 'Ocultar pregunta' : 'Activar pregunta'} onClick={() => updateQuestion(question.id, 'active', !question.active)} data-testid={`button-toggle-${question.id}`}>{question.active ? <X size={16} /> : <Check size={16} />}</button></div></div>
        <label className="field">Título de la pregunta<input value={question.title} onChange={(event) => updateQuestion(question.id, 'title', event.target.value)} placeholder="Un título breve para identificarla" data-testid={`input-title-${question.id}`} /></label>
        <label className="field">Enunciado<textarea value={question.prompt} onChange={(event) => updateQuestion(question.id, 'prompt', event.target.value)} placeholder="¿Qué te gustaría que la persona postulante considere?" data-testid={`input-prompt-${question.id}`} /></label>
        <div className="editor-bottom"><label className="field time-field">Tiempo disponible (segundos)<input type="number" min={30} max={900} step={1} value={question.timeLimitSeconds} onChange={(event) => updateQuestion(question.id, 'timeLimitSeconds', Number(event.target.value))} data-testid={`input-time-${question.id}`} /><small>Ingresa un valor entre 30 y 900 segundos.</small></label><span className="editor-index">Se muestra como pregunta {index + 1}</span></div>
      </article>)}</div>}
    {questions.length > 0 && <button className="add-question" onClick={addQuestion} data-testid="button-add-question"><Plus size={17} /> Agregar otra pregunta</button>}
    <div className="admin-footer-note"><ShieldCheck size={16} /><span>Los cambios se aplican a las nuevas evaluaciones. Las sesiones activas mantienen sus preguntas originales.</span></div>
  </main>;
}

function SubmissionPage() {
  const [, setLocation] = useLocation();
  const params = useParams<{ id: string }>();
  const id = params.id || '';
  const detailQuery = useGetAssessmentSubmission(id, { query: { enabled: !!id, queryKey: getGetAssessmentSubmissionQueryKey(id) } });
  const detail = detailQuery.data;
  if (detailQuery.isLoading) return <main className="admin-content"><Skeleton className="h-44" /><Skeleton className="mt-4 h-64" /></main>;
  if (detailQuery.isError || !detail) return <main className="admin-content"><ErrorPanel message="No pudimos abrir esta postulación." retry={() => detailQuery.refetch()} /><Button className="button-secondary" onClick={() => setLocation('/admin')}><ArrowLeft size={16} /> Volver a postulaciones</Button></main>;
  const submission = detail.submission;
  return <main className="admin-content page-enter"><button className="back-link admin-back" onClick={() => setLocation('/admin')}><ArrowLeft size={16} /> Todas las postulaciones</button>
    <div className="admin-heading detail-heading"><div><Eyebrow>Revisión de postulación / {dateLabel(submission.createdAt)}</Eyebrow><h1>{submission.fullName}</h1><p>{submission.email}</p></div><span className={`status-pill ${submission.status}`}><i />{statusLabel(submission.status)}</span></div>
     <section className="candidate-summary"><div><span>Cargo al que postula</span><strong><RoleName role={submission.role} /></strong></div><div><span>Teléfono</span><strong>{detail.phone || 'No informado'}</strong></div><div><span>Disponibilidad</span><strong>{detail.availability || 'No informada'}</strong></div><div><span>Pretensión de renta</span><strong>{detail.salaryExpectation || 'No informada; revisar respuesta de postulación'}</strong></div><div><span>Estado del correo</span><strong>{notificationLabel(submission.notificationStatus)}</strong></div><div><span>Evaluación completada</span><strong>{dateLabel(submission.completedAt)}</strong></div><div><span>Respuestas</span><strong>{new Intl.NumberFormat('es-CL').format(submission.answerCount)}</strong></div></section>
     <section className="answers-section"><div className="table-heading"><div><Eyebrow>Guía de revisión</Eyebrow><h2>Evalúa conductas observables</h2></div></div><article className="answer-review-card"><p className="review-prompt">Usa la misma escala para todas las personas: 1 = respuesta vaga o que descuida la seguridad, honestidad o calidad; 2 = respuesta adecuada pero incompleta; 3 = respuesta concreta, responsable y equilibrada entre rapidez y calidad.</p><p><strong>Fíjate en:</strong> asumir errores y avisar a tiempo; organizar el trabajo sin saltarse revisiones; escuchar y resolver reclamos con respeto; ofrecer servicios según la necesidad del cliente, sin presión; y cumplir horarios o comunicar problemas con anticipación. Para jefatura, observa además cómo prioriza, distribuye tareas y corrige al equipo.</p><p className="small-muted">Esta guía compara respuestas relacionadas con el trabajo; no es un diagnóstico psicológico ni debe usarse como criterio único de contratación.</p></article></section>
    <section className="answers-section"><div className="table-heading"><div><Eyebrow>Respuestas de la persona postulante</Eyebrow><h2>Revisión de respuestas</h2></div><span className="count-pill">{new Intl.NumberFormat('es-CL').format(detail.answers.length)} {detail.answers.length === 1 ? 'respuesta' : 'respuestas'}</span></div>
      {detail.answers.length === 0 ? <div className="empty-table"><h3>Aún no hay respuestas guardadas</h3><p>Las respuestas aparecerán aquí cuando la persona comience la evaluación.</p></div> : detail.answers.map((item, index) => <article className="answer-review-card" key={item.questionId}><div className="answer-review-top"><span className="question-number">{String(index + 1).padStart(2, '0')}</span><div><Eyebrow>Pregunta {index + 1} · {new Intl.NumberFormat('es-CL').format(item.timeSpentSeconds)} s utilizados</Eyebrow><h3>{item.title}</h3></div></div><p className="review-prompt">{item.prompt}</p><div className="candidate-answer">{item.answer || <span className="small-muted">No se ingresó una respuesta.</span>}</div></article>)}
    </section>
    {submission.status === 'completed' && <section className="answers-section admin-chat-section"><div className="table-heading"><div><Eyebrow>Seguimiento de postulación</Eyebrow><h2>Conversación privada</h2></div></div><PrivateChat mode="admin" submissionId={submission.id} /></section>}
  </main>;
}

function ClerkCacheInvalidator() {
  const { addListener } = useClerk();
  const client = useQueryClient();
  const previous = useRef<string | null | undefined>(undefined);
  useEffect(() => addListener(({ user }) => {
    const id = user?.id ?? null;
    if (previous.current !== undefined && previous.current !== id) client.clear();
    previous.current = id;
  }), [addListener, client]);
  return null;
}

function RoutedPages() {
  return <>
    <ClerkCacheInvalidator />
    <Switch>
      <Route path="/" component={HomeRedirect} />
      <Route path="/apply/:role" component={ApplyPage} />
      <Route path="/chat" component={CandidateChatPage} />
      <Route path="/admin"><AdminGuard><AdminHome /></AdminGuard></Route>
      <Route path="/admin/invitations"><AdminGuard><InvitationPage /></AdminGuard></Route>
      <Route path="/admin/questions"><AdminGuard><QuestionsPage /></AdminGuard></Route>
      <Route path="/admin/submissions/:id"><AdminGuard><SubmissionPage /></AdminGuard></Route>
      <Route component={NotFound} />
    </Switch>
  </>;
}

function ClerkRouter() {
  const [, setLocation] = useLocation();
  return <ClerkProvider
    publishableKey={clerkPubKey}
    proxyUrl={clerkProxyUrl}
    appearance={appearance}
    signInUrl={`${basePath}/sign-in`}
    signUpUrl={`${basePath}/sign-up`}
    localization={{
      ...esES,
      signIn: { start: { title: 'Acceso de administración', subtitle: 'Inicia sesión para revisar las postulaciones de Ecoclean Car.', actionText: '¿Aún no tienes acceso?', actionLink: 'Crear cuenta' } },
      signUp: { start: { title: 'Crear acceso de administración', subtitle: 'Configura una cuenta para el panel privado de selección.', actionText: '¿Ya tienes una cuenta?', actionLink: 'Inicia sesión' } },
    }}
      routerPush={(to: string) => setLocation(stripBase(to))}
      routerReplace={(to: string) => setLocation(stripBase(to), { replace: true })}
  >
    <QueryClientProvider client={queryClient}>
      <Switch>
        <Route path="/sign-in/*?"><main className="auth-page"><Brand /><SignIn routing="path" path={`${basePath}/sign-in`} signUpUrl={`${basePath}/sign-up`} /></main></Route>
        <Route path="/sign-up/*?"><main className="auth-page"><Brand /><SignUp routing="path" path={`${basePath}/sign-up`} signInUrl={`${basePath}/sign-in`} /></main></Route>
        <Route><RoutedPages /></Route>
      </Switch>
    </QueryClientProvider>
  </ClerkProvider>;
}

function App() {
  if (!clerkPubKey) throw new Error('Falta configurar la clave pública de Clerk.');
  return <WouterRouter base={basePath}><ClerkRouter /></WouterRouter>;
}

export default App;
