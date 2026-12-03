import { ImagePlus, Send } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useCommandStore } from '../../store/useCommandStore';

interface GbpQueueItem {
  id: string;
  client_id: string;
  external_job_id: string | null;
  job_type: string | null;
  what_we_found: string | null;
  photo_urls: string[];
  gbp_post_status: string | null;
  created_at: string | null;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('Failed to read selected photo'));
    reader.readAsDataURL(file);
  });
}

/**
 * Per-client GBP Post Queue & Photo Upload tab backed by ops `seo_jobs` + Supabase Storage.
 */
export function GbpPostQueueTab({ clientId }: { clientId: string }) {
  const showToast = useCommandStore((s) => s.showToast);
  const [items, setItems] = useState<GbpQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [postCopy, setPostCopy] = useState('');
  const [ctaType, setCtaType] = useState<'BOOK' | 'CALL' | 'LEARN_MORE'>('BOOK');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const refreshQueue = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api.getGbpQueue(clientId);
      setItems(rows);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load GBP queue');
    } finally {
      setLoading(false);
    }
  }, [clientId, showToast]);

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!postCopy.trim()) return;
    setSubmitting(true);
    try {
      let photoPayload: { photo_base64?: string; photo_filename?: string; photo_content_type?: string } = {};
      if (selectedFile) {
        photoPayload = {
          photo_base64: await readFileAsBase64(selectedFile),
          photo_filename: selectedFile.name,
          photo_content_type: selectedFile.type || 'image/jpeg',
        };
      }
      const created = await api.enqueueGbpPost(clientId, {
        post_copy: postCopy.trim(),
        cta_type: ctaType,
        ...photoPayload,
      });
      setItems((prev) => [created, ...prev]);
      setPostCopy('');
      setSelectedFile(null);
      showToast('Queued GBP post & photo');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to queue GBP post');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden lg:grid-cols-5" data-testid="gbp-post-queue-tab">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-col gap-3 rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] p-4 lg:col-span-2"
      >
        <div className="text-[13.5px] font-semibold text-[var(--cd-text)]">Queue GBP Post + Photo</div>
        <textarea
          value={postCopy}
          onChange={(e) => setPostCopy(e.target.value)}
          rows={4}
          placeholder="Write GBP post copy (max 1,500 chars)..."
          className="rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] p-2.5 text-[12.5px] text-[var(--cd-text)]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="CTA Button"
            value={ctaType}
            onChange={(e) => setCtaType(e.target.value as 'BOOK' | 'CALL' | 'LEARN_MORE')}
            className="h-8 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-2.5 text-[12px] text-[var(--cd-text)]"
          >
            <option value="BOOK">CTA: Book</option>
            <option value="CALL">CTA: Call Now</option>
            <option value="LEARN_MORE">CTA: Learn More</option>
          </select>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--cd-border)] bg-[var(--cd-canvas)] px-3 text-[12px] text-[var(--cd-text)] hover:opacity-80">
            <ImagePlus className="h-3.5 w-3.5" />
            <span className="max-w-[140px] truncate">{selectedFile ? selectedFile.name : 'Upload photo'}</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={submitting || !postCopy.trim()}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[var(--cd-cta-bg)] px-3 text-[12.5px] font-medium text-[var(--cd-cta-fg)] disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" />
          <span>{submitting ? 'Queuing...' : 'Queue GBP Post'}</span>
        </button>
      </form>

      <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--cd-border)] bg-[var(--cd-surface)] lg:col-span-3">
        <div className="flex items-center justify-between border-b border-[var(--cd-border)] px-4 py-2.5">
          <span className="text-[13px] font-semibold text-[var(--cd-text)]">Queued &amp; Posted ({items.length})</span>
          <button type="button" onClick={() => void refreshQueue()} className="text-[11.5px] text-[var(--cd-muted)] hover:text-[var(--cd-text)]">
            Refresh
          </button>
        </div>
        <div className="flex-1 divide-y divide-[var(--cd-border)] overflow-y-auto">
          {loading ? (
            <div className="p-6 text-center text-[12.5px] text-[var(--cd-muted)]">Loading GBP queue...</div>
          ) : items.length === 0 ? (
            <div className="p-6 text-center text-[12.5px] text-[var(--cd-muted)]">No GBP posts queued yet for {clientId}.</div>
          ) : (
            items.map((it) => (
              <div key={it.id} className="flex items-start justify-between gap-3 p-3.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded bg-[var(--cd-canvas)] px-1.5 py-0.5 font-mono text-[var(--cd-text)]">
                      {it.job_type ?? 'POST'}
                    </span>
                    <span className="rounded bg-[var(--cd-indigo-bg)] px-1.5 py-0.5 font-medium text-[var(--cd-accent)]">
                      {it.gbp_post_status ?? 'queued'}
                    </span>
                    {it.external_job_id && <span className="text-[var(--cd-muted)]">{it.external_job_id}</span>}
                  </div>
                  <p className="text-[12.5px] text-[var(--cd-text)]">{it.what_we_found}</p>
                </div>
                {it.photo_urls.length > 0 && (
                  <img
                    src={it.photo_urls[0]}
                    alt="GBP post attachment"
                    className="h-12 w-12 shrink-0 rounded-md border border-[var(--cd-border)] object-cover"
                  />
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
