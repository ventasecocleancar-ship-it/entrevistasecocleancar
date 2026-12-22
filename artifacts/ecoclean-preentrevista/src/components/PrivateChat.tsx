import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, Clipboard, LoaderCircle, LockKeyhole, MessageSquareText, Send } from 'lucide-react';
import {
  getGetAdminAssessmentChatMessagesQueryKey,
  getGetCandidateChatMessagesQueryKey,
  useGetAdminAssessmentChatMessages,
  useGetCandidateChatMessages,
  useSendAdminAssessmentChatMessage,
  useSendCandidateChatMessage,
  useUpdateAdminAssessmentChatAccess,
} from '@workspace/api-client-react';
import type { ChatMessage } from '@workspace/api-client-react';

type PrivateChatProps =
  | { mode: 'candidate'; accessToken: string; shareUrl?: string }
  | { mode: 'admin'; submissionId: string };

const MAX_MESSAGE_LENGTH = 4000;

function dateTimeLabel(date: string) {
  return new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(date));
}

export default function PrivateChat(props: PrivateChatProps) {
  const candidate = props.mode === 'candidate';
  const accessToken = candidate ? props.accessToken : '';
  const submissionId = candidate ? '' : props.submissionId;
  const queryKey = candidate
    ? getGetCandidateChatMessagesQueryKey({ accessToken })
    : getGetAdminAssessmentChatMessagesQueryKey(submissionId);
  const candidateQuery = useGetCandidateChatMessages(
    { accessToken },
    { query: { queryKey, enabled: candidate && !!accessToken, refetchInterval: 5000, refetchOnWindowFocus: true } },
  );
  const adminQuery = useGetAdminAssessmentChatMessages(
    submissionId,
    { query: { queryKey, enabled: !candidate && !!submissionId, refetchInterval: 5000, refetchOnWindowFocus: true } },
  );
  const query = candidate ? candidateQuery : adminQuery;
  const sendCandidate = useSendCandidateChatMessage();
  const sendAdmin = useSendAdminAssessmentChatMessage();
  const updateAccess = useUpdateAdminAssessmentChatAccess();
  const sending = candidate ? sendCandidate.isPending : sendAdmin.isPending;
  const mutationError = candidate ? sendCandidate.isError : sendAdmin.isError;
  const chatEnabled = query.data?.enabled === true;
  const chatAccessReady = query.data?.chatAccessReady === true;
  const client = useQueryClient();
  const [draft, setDraft] = useState('');
  const [copied, setCopied] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const messages = query.data?.messages ?? [];

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const message = draft.trim();
    if (!message || sending) return;
    const onSuccess = (result: { message: ChatMessage }) => {
      client.setQueryData<{ messages: ChatMessage[] }>(queryKey, (current) => ({
        messages: [...(current?.messages ?? []), result.message],
      }));
      void client.invalidateQueries({ queryKey });
      setDraft('');
    };
    if (candidate) {
      sendCandidate.mutate({ params: { accessToken }, data: { message } }, { onSuccess });
    } else {
      sendAdmin.mutate({ id: submissionId, data: { message } }, { onSuccess });
    }
  };

  const copyLink = async () => {
    if (!candidate || !props.shareUrl) return;
    let success = false;
    try {
      await navigator.clipboard.writeText(props.shareUrl);
      success = true;
    } catch {
      const field = document.createElement('textarea');
      field.value = props.shareUrl;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      success = document.execCommand('copy');
      document.body.removeChild(field);
    }
    setCopied(success);
    if (success) window.setTimeout(() => setCopied(false), 2200);
  };
  const toggleAccess = () => {
    if (candidate || !submissionId || !query.data || updateAccess.isPending) return;
    updateAccess.mutate({ id: submissionId, data: { enabled: !chatEnabled } }, {
      onSuccess: (result) => {
        client.setQueryData<{ enabled: boolean; messages: ChatMessage[] }>(queryKey, (current) => ({
          enabled: result.enabled,
          messages: current?.messages ?? [],
        }));
        void client.invalidateQueries({ queryKey });
      },
    });
  };

  return <section className={`private-chat ${candidate ? 'candidate-chat' : 'admin-chat'}`} data-testid={`section-chat-${props.mode}`}>
    <div className="chat-heading">
      <span className="chat-heading-icon"><MessageSquareText size={19} /></span>
      <div className="chat-title-copy">
        <span className="eyebrow">{candidate ? 'Canal privado' : 'Comunicación privada'}</span>
        <h2>{candidate ? 'Conversación con selección' : 'Conversación con la persona postulante'}</h2>
        <p><LockKeyhole size={13} /> Los mensajes quedan guardados en esta postulación.</p>
      </div>
    </div>
    {candidate && props.shareUrl && <div className="chat-link-note" data-testid="notice-save-chat-link">
      <div><strong>Guarda este enlace para volver a la conversación.</strong><span>{chatEnabled ? 'También puedes abrirlo en otro dispositivo. No compartas este enlace con otras personas.' : 'Solo podrás usarlo si el equipo de selección habilita el chat después de seleccionarte.'}</span></div>
      <button type="button" className="chat-copy-button" onClick={copyLink} data-testid="button-copy-chat-link"><Clipboard size={15} /> {copied ? 'Enlace copiado' : 'Copiar enlace'}</button>
    </div>}
    {!candidate && <div className={`chat-access-control ${chatEnabled ? 'is-enabled' : ''}`} data-testid="control-chat-access">
      <div><strong>{chatEnabled ? 'Chat habilitado' : 'Chat deshabilitado'}</strong><span>{!chatAccessReady ? 'Esta postulación no tiene un enlace de conversación disponible, por lo que no se puede habilitar.' : chatEnabled ? 'La persona puede leer y enviar mensajes. Puedes quitarle el acceso en cualquier momento.' : 'Habilítalo solo después de seleccionar a esta persona. Hasta entonces no podrá leer ni enviar mensajes.'}</span></div>
      <button type="button" onClick={toggleAccess} disabled={!query.data || !chatAccessReady || query.isError || updateAccess.isPending} data-testid="button-toggle-chat-access">
        {updateAccess.isPending ? 'Actualizando…' : !chatAccessReady ? 'Sin enlace' : chatEnabled ? <><LockKeyhole size={15} /> Deshabilitar chat</> : <><Check size={15} /> Habilitar chat</>}
      </button>
      {updateAccess.isError && <span className="chat-access-error" role="alert" data-testid="error-toggle-chat-access">No se pudo cambiar el acceso. Inténtalo nuevamente.</span>}
    </div>}

    {candidate && !chatEnabled && !query.isLoading && !query.isError ? <div className="chat-disabled-state" data-testid="notice-chat-disabled">
      <span><LockKeyhole size={21} /></span><strong>El chat todavía no está habilitado</strong>
      <p>Ecoclean Car podrá habilitarlo si te selecciona. Hasta entonces no podrás leer ni enviar mensajes.</p>
    </div> : <div className="chat-transcript" ref={listRef} aria-live="polite" data-testid={`list-chat-messages-${props.mode}`}>
      {query.isLoading ? <div className="chat-loading" aria-label="Cargando conversación" data-testid="loading-chat-messages">
        <div className="chat-skeleton-line" /><div className="chat-skeleton-line short" /><div className="chat-skeleton-line theirs" />
      </div> : query.isError ? <div className="chat-state chat-failed" role="alert" data-testid="error-chat-messages">
        <AlertCircle size={19} /><div><strong>No pudimos cargar la conversación.</strong><span>Revisa tu conexión e inténtalo nuevamente.</span></div>
        <button type="button" onClick={() => void query.refetch()} data-testid="button-retry-chat">Reintentar</button>
      </div> : messages.length === 0 ? <div className="chat-empty" data-testid="empty-chat-messages">
        <span><MessageSquareText size={20} /></span><strong>Aún no hay mensajes</strong>
        <p>{candidate ? 'Cuando el equipo de selección te escriba, verás el mensaje aquí.' : chatEnabled ? 'Puedes iniciar la conversación con un mensaje breve y respetuoso.' : 'Habilita el chat después de seleccionar a esta persona para iniciar la conversación.'}</p>
      </div> : <div className="chat-message-list">{messages.map((message) => {
        const mine = candidate ? message.sender === 'candidate' : message.sender === 'admin';
        return <article className={`chat-message ${mine ? 'mine' : 'theirs'}`} key={message.id} data-testid={`message-chat-${message.id}`}>
          <div className="chat-message-meta"><strong>{mine ? candidate ? 'Tú' : 'Selección' : candidate ? 'Equipo de selección' : 'Persona postulante'}</strong><time dateTime={message.createdAt}>{dateTimeLabel(message.createdAt)}</time></div>
          <p>{message.message}</p>
        </article>;
      })}</div>}
    </div>}
    {chatEnabled && <form className="chat-composer" onSubmit={submit}>
      {mutationError && <p className="chat-send-error" role="alert" data-testid="error-send-chat">No se pudo enviar el mensaje. Inténtalo nuevamente.</p>}
      <label className="sr-only" htmlFor={`chat-message-${props.mode}`}>Escribe un mensaje</label>
      <textarea id={`chat-message-${props.mode}`} value={draft} maxLength={MAX_MESSAGE_LENGTH} onChange={(event) => setDraft(event.target.value)} placeholder="Escribe un mensaje…" rows={3} disabled={sending || query.isError} data-testid={`input-chat-message-${props.mode}`} />
      <div className="chat-compose-footer"><span data-testid={`text-chat-character-count-${props.mode}`}>{draft.length.toLocaleString('es-CL')} / 4.000</span>
        <button type="submit" disabled={sending || !draft.trim() || query.isError} className="button chat-send-button" data-testid={`button-send-chat-${props.mode}`}>
          {sending ? <><LoaderCircle size={15} className="chat-spinner" /> Enviando…</> : <>Enviar mensaje <Send size={15} /></>}
        </button>
      </div>
    </form>}
    {chatEnabled && <p className="chat-retention"><Check size={14} /> Esta conversación se guarda para que ambas partes puedan consultarla.</p>}
  </section>;
}
