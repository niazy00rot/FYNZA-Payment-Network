import { useState } from 'react';
import { api } from '../api';

const ENGINE_LABEL = { rekognition: 'Amazon Rekognition', comprehend: 'Amazon Comprehend', none: 'not configured' };

export default function Identity() {
  const [preview, setPreview] = useState(null);
  const [payload, setPayload] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const pick = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setError(null);
    setResult(null);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      setPreview(dataUrl);
      setPayload(dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const verify = async () => {
    if (!payload) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.verifyIdentity(payload));
    } catch (err) {
      setError(err.body?.message ?? 'Could not verify the document.');
    } finally {
      setBusy(false);
    }
  };

  const verdict = result?.verification;
  const engine = verdict ? ENGINE_LABEL[verdict.engine] ?? verdict.engine : null;

  return (
    <div className="space-y-5">
      <header>
        <div className="eyebrow">Document check</div>
        <h1 className="display mt-1 text-[26px]">Identity document</h1>
        <p className="mt-1.5 max-w-2xl text-[13px] text-muted">
          The photo goes to FYNZA's private bucket through the instance role, then Amazon Rekognition reads it and returns
          what it found. This is the only place in FYNZA where a machine learning model makes a decision.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-[1.05fr_0.95fr]">
        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-bold">1 · The document</h2>
            <span className="chip bg-canvas text-muted">JPEG or PNG · up to 5 MB</span>
          </div>

          <label
            className="group relative block cursor-pointer overflow-hidden rounded-2xl border border-dashed border-line bg-canvas/60 transition hover:border-brand/40 dark:border-white/15 dark:bg-white/[0.03]"
            style={{ aspectRatio: '16 / 10' }}
          >
            <input type="file" accept="image/jpeg,image/png" onChange={pick} className="sr-only" />

            {preview ? (
              <>
                <img src={preview} alt="Selected document" className="h-full w-full object-contain" />
                <span className="pointer-events-none absolute left-3 top-3 h-5 w-5 rounded-tl-md border-l-2 border-t-2 border-success/70" />
                <span className="pointer-events-none absolute right-3 top-3 h-5 w-5 rounded-tr-md border-r-2 border-t-2 border-success/70" />
                <span className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 rounded-bl-md border-b-2 border-l-2 border-success/70" />
                <span className="pointer-events-none absolute bottom-3 right-3 h-5 w-5 rounded-br-md border-b-2 border-r-2 border-success/70" />
              </>
            ) : (
              <div className="grid h-full place-items-center px-6 text-center">
                <div>
                  <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-[19px] text-brand">⌁</div>
                  <p className="mt-3 text-[13px] font-semibold">Drop a photo of the document</p>
                  <p className="mt-1 text-[11.5px] text-muted">or click to choose a file</p>
                </div>
              </div>
            )}

            {busy && (
              <div className="absolute inset-0 bg-navy/55 backdrop-blur-[1px]">
                <div className="scanline" />
                <div className="absolute inset-x-0 bottom-3 flex justify-center">
                  <span className="rounded-full bg-white/95 px-3 py-1.5 text-[11.5px] font-semibold text-navy">
                    Analysing with {engine ?? 'Amazon Rekognition'}…
                  </span>
                </div>
              </div>
            )}
          </label>

          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            <button className="btn btn-primary flex-1" onClick={verify} disabled={!payload || busy}>
              {busy ? 'Analysing…' : 'Verify document'}
            </button>
            {preview && !busy ? (
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setPreview(null);
                  setPayload(null);
                  setResult(null);
                  setError(null);
                }}
              >
                Clear
              </button>
            ) : null}
          </div>

          {error ? <p className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">{error}</p> : null}
          {result && result.storageAvailable === false ? (
            <p className="mt-3 rounded-xl bg-warn-soft px-3 py-2 text-[12px] text-warn">
              Object storage is not configured on this server, so nothing was stored. The analysis still ran.
            </p>
          ) : null}
        </section>

        <section className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-bold">2 · What the engine returned</h2>
            {engine ? <span className="chip bg-brand-soft text-brand">{engine}</span> : null}
          </div>

          {!verdict && !busy && (
            <div className="space-y-3">
              <p className="text-[12.5px] text-muted">Nothing analysed yet. When you verify, this panel shows the engine's own output, not a summary of it.</p>
              <ol className="space-y-2 text-[12.5px] text-muted">
                <li className="flex gap-2"><span className="num text-brand">1</span> the bytes are written to the private bucket with AES256</li>
                <li className="flex gap-2"><span className="num text-brand">2</span> DetectText and DetectFaces run on the same bytes</li>
                <li className="flex gap-2"><span className="num text-brand">3</span> the text lines and the face count decide the verdict</li>
              </ol>
            </div>
          )}

          {busy && (
            <div className="space-y-3">
              <div className="skeleton h-10 w-full rounded-xl" />
              <div className="grid grid-cols-3 gap-2">
                {[0, 1, 2].map((index) => <div key={index} className="skeleton h-14 rounded-xl" />)}
              </div>
              <div className="skeleton h-3 w-2/3 rounded-full" />
              <div className="skeleton h-3 w-1/2 rounded-full" />
            </div>
          )}

          {verdict && !busy && (
            <div className="space-y-4">
              <div className={`animate-pop rounded-2xl px-4 py-3 ${verdict.documentLike ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                <div className="flex items-center gap-2 text-[14px] font-bold">
                  <span className="grid h-6 w-6 place-items-center rounded-full bg-white/70 text-[12px]">{verdict.documentLike ? '✓' : '!'}</span>
                  {verdict.documentLike ? 'Readable identity document' : 'Not readable as an identity document'}
                </div>
                <p className="mt-1 text-[12px] opacity-80">{verdict.reason}</p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl border border-line p-2.5 text-center dark:border-white/10">
                  <div className="metric text-[18px] font-bold">{verdict.textLines}</div>
                  <div className="text-[10.5px] text-muted">text lines</div>
                </div>
                <div className="rounded-xl border border-line p-2.5 text-center dark:border-white/10">
                  <div className="metric text-[18px] font-bold">{verdict.faces}</div>
                  <div className="text-[10.5px] text-muted">faces</div>
                </div>
                <div className="rounded-xl border border-line p-2.5 text-center dark:border-white/10">
                  <div className={`metric text-[18px] font-bold ${verdict.stored ? 'text-success' : 'text-muted'}`}>{verdict.stored ? 'AES256' : '—'}</div>
                  <div className="text-[10.5px] text-muted">in the bucket</div>
                </div>
              </div>

              {verdict.sample?.length ? (
                <div>
                  <div className="eyebrow mb-1.5">Lines the engine read</div>
                  <div className="stagger flex flex-wrap gap-1.5">
                    {verdict.sample.map((line) => (
                      <span key={line} className="rounded-lg border border-success/25 bg-success-soft px-2 py-1 text-[11.5px] font-medium text-success">
                        {line}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}

              {verdict.key ? (
                <div>
                  <div className="eyebrow mb-1">Object key</div>
                  <div className="num truncate rounded-lg bg-canvas px-2 py-1.5 text-[10.5px] text-muted dark:bg-white/5" title={verdict.key}>{verdict.key}</div>
                </div>
              ) : null}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
