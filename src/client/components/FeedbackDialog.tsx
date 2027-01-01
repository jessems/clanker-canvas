import { useEffect, useState, type FormEvent, type RefObject } from 'react';
import { Camera, Check, LoaderCircle, Send, X } from 'lucide-react';
import { screenshotPage } from '@clanker-canvas/react';
import { MAX_FEEDBACK_LENGTH, type FeedbackRequest } from '../../shared/feedback.js';

type Status = 'writing' | 'capturing' | 'sending' | 'sent';

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function send(feedback: FeedbackRequest): Promise<void> {
  const response = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(feedback),
  }).catch(() => { throw new Error('Couldn’t reach the server. Check your connection and try again.'); });
  if (response.ok) return;
  const { error } = await response.json().catch(() => ({})) as { error?: string };
  throw new Error(error ?? 'Your feedback couldn’t be sent. Try again in a moment.');
}

/** React's autoFocus runs once, on mount. A dialog looks for the attribute each time it opens. */
const focusOnOpen = (field: HTMLElement | null) => field?.setAttribute('autofocus', '');

export function FeedbackDialog({ ref }: { ref: RefObject<HTMLDialogElement | null> }) {
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [screenshot, setScreenshot] = useState<string>();
  const [status, setStatus] = useState<Status>('writing');
  const [error, setError] = useState('');
  const close = () => ref.current?.close();

  useEffect(() => {
    const dialog = ref.current;
    const onClose = () => setStatus((s) => (s === 'sent' ? 'writing' : s));
    dialog?.addEventListener('close', onClose);
    return () => dialog?.removeEventListener('close', onClose);
  }, [ref]);

  const capture = async () => {
    setStatus('capturing');
    setError('');
    try {
      setScreenshot(await readDataUrl(await screenshotPage(document.getElementById('root')!)));
    } catch {
      setError('This browser couldn’t take a screenshot. You can still send your message.');
    }
    setStatus('writing');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (status !== 'writing') return;
    setStatus('sending');
    setError('');
    try {
      await send({
        message,
        email,
        screenshot: screenshot?.split(',')[1],
        page: window.location.pathname === '/' ? 'home' : 'board',
        screen: `${window.innerWidth} × ${window.innerHeight}`,
      });
      setMessage('');
      setScreenshot(undefined);
      setStatus('sent');
    } catch (reason) {
      setError((reason as Error).message);
      setStatus('writing');
    }
  };

  return (
    <dialog ref={ref} className="home-dialog feedback-dialog" aria-labelledby="feedback-title"
      onPointerDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <form onSubmit={submit}>
        <div className="flex items-center justify-between">
          <h2 id="feedback-title" className="font-display text-xl font-bold">{status === 'sent' ? 'Thank you!' : 'Send feedback'}</h2>
          <button type="button" aria-label="Close" className="p-1" onClick={close}><X size={18}/></button>
        </div>
        {status === 'sent' ? <>
          <p role="status" className="flex items-center gap-2 text-sm"><Check size={18} className="text-emerald-600"/>
            {email ? 'Your feedback is on its way. I’ll reply by email.' : 'Your feedback is on its way.'}
          </p>
          <button type="button" className="action primary" onClick={close}>Done</button>
        </> : <>
          <label>What’s on your mind?
            <textarea ref={focusOnOpen} required maxLength={MAX_FEEDBACK_LENGTH} value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder="Something broken, missing or nice"/>
          </label>
          <label>Your email, if you’d like a reply
            <input type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com"/>
          </label>
          {screenshot ? (
            <div className="relative">
              <img src={screenshot} alt="Screenshot that will be sent" className="max-h-44 w-full rounded-xl border border-[var(--surface-border)] object-contain"/>
              <button type="button" aria-label="Remove screenshot" onClick={() => setScreenshot(undefined)}
                className="absolute top-2 right-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white"><X size={16}/></button>
            </div>
          ) : (
            <button type="button" className="action" disabled={status !== 'writing'} onClick={capture}>
              {status === 'capturing' ? <LoaderCircle size={17} className="animate-spin"/> : <Camera size={17}/>}
              {status === 'capturing' ? 'Taking screenshot…' : 'Add a screenshot'}
            </button>
          )}
          {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
          <button type="submit" className="action primary" disabled={status !== 'writing'}>
            <Send size={16}/>{status === 'sending' ? 'Sending…' : 'Send'}
          </button>
          <p className="text-xs text-[var(--ink-secondary)]">Your browser and window size are included.</p>
        </>}
      </form>
    </dialog>
  );
}
