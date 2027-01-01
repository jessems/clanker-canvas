import { Fragment, useEffect, useRef, useState } from 'react';
import { Check, Download, FileText, Image as ImageIcon, LoaderCircle, Copy } from 'lucide-react';
import { EXPORT_FORMATS, exportFileName, type ExportFormat } from './renderBoard.js';

interface ExportMenuProps {
  title: string;
  /** Number of selected elements. Zero exports the whole board. */
  selectedCount: number;
  disabled: boolean;
  render: (format: ExportFormat) => Promise<Blob>;
  buttonClass: string;
  /** Where the menu opens, relative to the button. */
  menuClass: string;
}

const DOWNLOADS: Record<ExportFormat, { label: string; icon: React.ReactNode }> = {
  png: { label: 'Download PNG', icon: <ImageIcon className="h-4 w-4" /> },
  pdf: { label: 'Download PDF', icon: <FileText className="h-4 w-4" /> },
};

type Status = { state: 'idle' | 'working' | 'copied' } | { state: 'failed'; message: string };

function download(blob: Blob, name: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export function ExportMenu({ title, selectedCount, disabled, render, buttonClass, menuClass }: ExportMenuProps) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>({ state: 'idle' });
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [open]);

  const attempt = async (action: () => Promise<Status['state'] & ('idle' | 'copied')>) => {
    setStatus({ state: 'working' });
    try {
      const state = await action();
      setStatus({ state });
      if (state === 'idle') setOpen(false);
    } catch (error) {
      setStatus({ state: 'failed', message: error instanceof Error ? error.message : 'Export failed.' });
    }
  };
  const save = (format: ExportFormat) => attempt(async () => {
    download(await render(format), exportFileName(title, format));
    return 'idle';
  });
  const copy = () => attempt(async () => {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': render('png') })]);
    return 'copied';
  });

  const canCopy = typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);
  const item = (label: string, icon: React.ReactNode, onClick: () => void) => (
    <button
      type="button"
      role="menuitem"
      disabled={status.state === 'working'}
      onClick={onClick}
      className="flex h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium text-[var(--ink-primary)] transition hover:bg-black/5 disabled:opacity-50 @min-[640px]:h-9 dark:hover:bg-white/10"
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div
      ref={container}
      className="relative"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <button
        type="button"
        title="Export as image or PDF"
        aria-label="Export"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          setStatus({ state: 'idle' });
          setOpen((o) => !o);
        }}
        className={buttonClass}
      >
        <Download className="h-4 w-4" />
      </button>
      {open && (
        <div role="menu" aria-label="Export" className={`studio-panel absolute z-50 w-52 rounded-xl p-1.5 ${menuClass}`}>
          <p className="px-2.5 pt-1 pb-1.5 text-[11.5px] font-semibold text-[var(--ink-secondary)]">
            {selectedCount ? `Export selection (${selectedCount})` : 'Export whole board'}
          </p>
          {canCopy && item(
            status.state === 'copied' ? 'Copied' : 'Copy image',
            status.state === 'copied' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />, copy)}
          {EXPORT_FORMATS.map((format) => (
            <Fragment key={format}>{item(DOWNLOADS[format].label, DOWNLOADS[format].icon, () => save(format))}</Fragment>
          ))}
          {status.state === 'working' && (
            <p role="status" className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-[var(--ink-secondary)]">
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> Exporting…
            </p>
          )}
          {status.state === 'failed' && (
            <p role="alert" className="px-2.5 py-1.5 text-[12px] text-rose-600 dark:text-rose-400">{status.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
