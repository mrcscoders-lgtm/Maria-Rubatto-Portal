import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Mail,
  MailOpen,
  Send,
} from 'lucide-react';
import type { PortalMessage, PortalUser } from '../types/portal';
import { parseJsonSafe } from '../utils/api';

interface MessagesSectionProps {
  token: string;
  currentUser: PortalUser;
  onUnreadUpdated: () => Promise<void>;
}

function formatMessageTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function MessagesSection({
  token,
  currentUser,
  onUnreadUpdated,
}: MessagesSectionProps) {
  const [messages, setMessages] = useState<PortalMessage[]>([]);
  const [recipients, setRecipients] = useState<PortalUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<'all' | 'received' | 'sent'>('all');

  const [showCompose, setShowCompose] = useState(false);
  const [recipientId, setRecipientId] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const response = await fetch('/api/messages', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await parseJsonSafe<{
        messages?: PortalMessage[];
        recipients?: PortalUser[];
        error?: string;
      }>(response);
      if (!response.ok) {
        throw new Error(data.error || 'Unable to load messages.');
      }
      const nextRecipients = data.recipients ?? [];
      setMessages(data.messages ?? []);
      setRecipients(nextRecipients);
      setRecipientId((prev) =>
        prev && nextRecipients.some((r) => r.id === prev)
          ? prev
          : nextRecipients[0]?.id || ''
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to load messages.'
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages]);

  const filteredMessages = useMemo(() => {
    if (filterMode === 'received') {
      return messages.filter((m) => m.recipientId === currentUser.id);
    }
    if (filterMode === 'sent') {
      return messages.filter((m) => m.senderId === currentUser.id);
    }
    return messages;
  }, [currentUser.id, filterMode, messages]);

  const unreadCount = useMemo(
    () =>
      messages.filter((m) => m.recipientId === currentUser.id && !m.readAt).length,
    [currentUser.id, messages]
  );

  async function handleSendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!recipientId) {
      setErrorMessage('Please choose a recipient.');
      return;
    }

    setSending(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const response = await fetch('/api/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          recipientId,
          subject: subject.trim(),
          body: body.trim(),
        }),
      });
      const data = await parseJsonSafe<{ message?: PortalMessage; error?: string }>(
        response
      );
      if (!response.ok) {
        throw new Error(data.error || 'Unable to send message.');
      }
      setSubject('');
      setBody('');
      setShowCompose(false);
      setStatusMessage('Message delivered.');
      await loadMessages();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to send message.'
      );
    } finally {
      setSending(false);
    }
  }

  async function handleMarkAsRead(msg: PortalMessage) {
    if (msg.recipientId !== currentUser.id || msg.readAt) return;
    try {
      const response = await fetch(`/api/messages/${msg.id}/read`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (response.ok) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === msg.id ? { ...m, readAt: new Date().toISOString() } : m
          )
        );
        await onUnreadUpdated();
      }
    } catch {
      // Non-blocking read indicator update
    }
  }

  return (
    <div className="space-y-5">
      {statusMessage && (
        <div className="flex items-center gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-[13px] text-emerald-900">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-[#f7f8fa] border border-[#e4e7eb] rounded-lg">
            {(['all', 'received', 'sent'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`px-3.5 py-1.5 text-[12px] font-bold rounded-md border-0 cursor-pointer capitalize whitespace-nowrap shrink-0 ${
                  filterMode === mode
                    ? 'bg-[#152a46] text-white'
                    : 'bg-transparent text-[#7a8391] hover:text-[#152a46]'
                }`}
              >
                {mode === 'all'
                  ? `All (${messages.length})`
                  : mode === 'received'
                    ? `Received${unreadCount > 0 ? ` · ${unreadCount} unread` : ''}`
                    : 'Sent'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCompose((prev) => !prev);
            setErrorMessage(null);
          }}
          disabled={recipients.length === 0}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          <span>{showCompose ? 'Close compose' : 'New message'}</span>
        </button>
      </div>

      {showCompose && (
        <form
          onSubmit={handleSendMessage}
          className="bg-white border border-[#e4e7eb] rounded-[10px] p-5 space-y-4"
        >
          <h2 className="m-0 font-serif-heritage text-[#152a46] text-[20px] font-medium">
            Send Direct Feedback Message
          </h2>

          <div className="grid grid-cols-1 min-[851px]:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="messageRecipientSelect"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Recipient
              </label>
              <select
                id="messageRecipientSelect"
                value={recipientId}
                onChange={(e) => setRecipientId(e.target.value)}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3 bg-white text-[14px]"
              >
                {recipients.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.role}
                    {r.role === 'student' && r.grade && r.section
                      ? ` · ${r.grade} · ${r.section}`
                      : ''}
                    )
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="messageSubjectInput"
                className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
              >
                Subject
              </label>
              <input
                id="messageSubjectInput"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Midterm Feedback & Study Plan"
                minLength={2}
                maxLength={120}
                required
                className="w-full h-[44px] border border-[#dce1e7] rounded-lg px-3.5 text-[14px]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="messageBodyInput"
              className="block mb-1.5 text-[12px] font-bold text-[#152a46]"
            >
              Message
            </label>
            <textarea
              id="messageBodyInput"
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Write your feedback or question..."
              minLength={2}
              maxLength={1000}
              required
              className="w-full border border-[#dce1e7] rounded-lg p-3.5 text-[14px]"
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setShowCompose(false)}
              className="px-4 py-2 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[13px] font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending}
              className="px-4 py-2 rounded-[7px] border-0 bg-[#d6ad32] hover:bg-[#c59d26] text-[#152a46] text-[13px] font-bold cursor-pointer disabled:opacity-70 whitespace-nowrap shrink-0"
            >
              {sending ? 'Sending...' : 'Send message'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center text-[#7a8391] text-[14px]">
          Loading messages...
        </div>
      ) : filteredMessages.length === 0 ? (
        <div className="bg-white border border-[#e4e7eb] rounded-[10px] p-8 text-center">
          <Mail className="w-8 h-8 text-[#7a8391] mx-auto mb-2.5" aria-hidden="true" />
          <h3 className="m-0 mb-1.5 font-serif-heritage text-[#152a46] text-[20px] font-medium">
            No messages yet
          </h3>
          <p className="m-0 text-[13px] text-[#7a8391]">
            {recipients.length === 0
              ? 'No assigned teachers or students are available to message yet.'
              : 'Use New message to send direct academic feedback or questions.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredMessages.map((msg) => {
            const isReceived = msg.recipientId === currentUser.id;
            const isUnread = isReceived && !msg.readAt;

            return (
              <article
                key={msg.id}
                className={`border rounded-[10px] p-5 bg-white transition-colors ${
                  isUnread ? 'border-[#d6ad32]' : 'border-[#e4e7eb]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3 mb-2">
                  <div>
                    <div className="text-[12px] text-[#7a8391] mb-1 tabular-nums">
                      <span className="font-bold text-[#152a46]">
                        {isReceived ? `From ${msg.senderName}` : `To ${msg.recipientName}`}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">
                        &middot;
                      </span>
                      <span className="capitalize">
                        {isReceived ? msg.senderRole : msg.recipientRole}
                      </span>
                      <span className="mx-1.5" aria-hidden="true">
                        &middot;
                      </span>
                      <span>{formatMessageTime(msg.createdAt)}</span>
                      {isUnread && (
                        <>
                          <span className="mx-1.5" aria-hidden="true">
                            &middot;
                          </span>
                          <span className="font-bold text-[#a87b10]">Unread</span>
                        </>
                      )}
                    </div>
                    <h3 className="m-0 text-[#152a46] text-[16px] font-bold">
                      {msg.subject}
                    </h3>
                  </div>

                  {isUnread ? (
                    <button
                      type="button"
                      onClick={() => handleMarkAsRead(msg)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[7px] bg-white border border-[#dce1e7] text-[#1d3557] text-[12px] font-bold cursor-pointer hover:border-[#d6ad32] whitespace-nowrap shrink-0"
                    >
                      <MailOpen className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Mark as read</span>
                    </button>
                  ) : isReceived ? (
                    <span className="text-[12px] text-[#7a8391] whitespace-nowrap shrink-0">
                      Read
                    </span>
                  ) : null}
                </div>

                <p className="m-0 text-[14px] text-[#243044] leading-relaxed whitespace-pre-line">
                  {msg.body}
                </p>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
