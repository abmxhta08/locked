import { useEffect, useRef, useState } from 'react';
import { Send, Trash2, Sparkles } from 'lucide-react';
import { useStore } from '../store/store';
import { ai } from '../lib/api';
import { buildContext } from '../lib/context';
import { ensureAiConsent } from '../components/AddFood';
import { IconButton, PageHeader, Spinner, toast, errMsg } from '../components/ui';
import { cn } from '../lib/utils';
import { CoachLogCard, splitCoachReply } from '../components/CoachLogCard';

const SUGGESTIONS = [
  'How am I doing this week?',
  'What should I eat for dinner to hit my protein?',
  'Should I add more cardio?',
  "I'm sore and tired — train or rest today?",
  'Why has my weight stalled?',
  'Review my last workout',
];

/** Tiny, safe markdown: **bold**, *italic*, bullet/numbered lists, paragraphs. */
function Markdown({ text }: { text: string }) {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s: string) =>
    esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, '$1<em>$2</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
  const html: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[-*•]\s+(.*)/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) {
        if (list) html.push(`</${list}>`);
        html.push(`<${kind}>`);
        list = kind;
      }
      html.push(`<li>${inline((ul || ol)![1])}</li>`);
      continue;
    }
    if (list) {
      html.push(`</${list}>`);
      list = null;
    }
    const h = line.match(/^#{1,4}\s+(.*)/);
    if (h) html.push(`<p><strong>${inline(h[1])}</strong></p>`);
    else if (line.trim()) html.push(`<p>${inline(line)}</p>`);
  }
  if (list) html.push(`</${list}>`);
  return <div className="prose-chat" dangerouslySetInnerHTML={{ __html: html.join('') }} />;
}

export default function Coach() {
  const chat = useStore((s) => s.chat);
  const { addChat, clearChat, profile } = useStore();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chat.length, busy]);

  async function send(msg: string) {
    const m = msg.trim();
    if (!m || busy || !ensureAiConsent()) return;
    const history = useStore
      .getState()
      .chat.slice(-16)
      .map((c) => ({
        role: c.role,
        text: [c.text, ...(c.logs || []).map((l) => `[food card: ${l.meal} ${l.date}: ${l.foods} (${l.status === 'logged' ? `logged, ${l.loggedKcal} kcal` : 'not logged yet'})]`)].filter(Boolean).join('\n') || '…',
      }));
    addChat({ role: 'user', text: m });
    setText('');
    setBusy(true);
    try {
      const r = await ai.coach(m, history, buildContext());
      const { text: reply, logs } = splitCoachReply(r.reply);
      addChat({ role: 'model', text: reply, ...(logs.length ? { logs } : {}) });
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Coach"
        right={
          chat.length > 0 && (
            <IconButton onClick={() => confirm('Clear the conversation?') && clearChat()} aria-label="Clear chat">
              <Trash2 className="size-5" />
            </IconButton>
          )
        }
      />
      <div className="flex flex-col gap-3 px-4 pt-4 pb-40">
        {chat.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <div className="flex size-14 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <Sparkles className="size-7" />
            </div>
            <div className="text-lg font-semibold">Hey{profile.name ? ` ${profile.name}` : ''}, what's up?</div>
          </div>
        )}
        {chat.map((c) => (
          <div
            key={c.id}
            className={cn('rounded-2xl px-3.5 py-2.5 text-[15px] leading-relaxed', c.logs?.length ? 'w-full' : 'max-w-[88%]', c.role === 'user' ? 'self-end bg-accent text-accent-ink' : 'self-start border border-line bg-surface')}
          >
            {c.role === 'user' ? c.text : c.text ? <Markdown text={c.text} /> : null}
            {c.logs?.map((l) => <CoachLogCard key={l.id} messageId={c.id} log={l} />)}
          </div>
        ))}
        {busy && (
          <div className="self-start rounded-2xl border border-line bg-surface px-4 py-3">
            <Spinner />
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="fixed inset-x-0 bottom-[calc(3.9rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-lg bg-gradient-to-t from-bg via-bg to-transparent px-4 pt-6 pb-2">
        {chat.length === 0 && (
          <div className="no-scrollbar mb-2 flex gap-2 overflow-x-auto">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)} className="shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-xs">
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
          className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-1.5"
        >
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !('ontouchstart' in window)) {
                e.preventDefault();
                send(text);
              }
            }}
            rows={1}
            placeholder="Message Coach…"
            className="max-h-32 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 outline-none"
          />
          <button type="submit" disabled={!text.trim() || busy} className="flex size-10 items-center justify-center rounded-xl bg-accent text-accent-ink disabled:opacity-40" aria-label="Send">
            <Send className="size-5" />
          </button>
        </form>
      </div>
    </>
  );
}
