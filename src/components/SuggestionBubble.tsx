import React, { useRef, useState } from 'react';
import { MessageSquarePlus, X, Send, CheckCircle2 } from 'lucide-react';

interface SuggestionEntry {
  id: string;
  category: 'suggestion' | 'bug' | 'feature';
  message: string;
  createdAt: string;
}

const STORAGE_KEY = 'solfacraft.suggestions.v1';

function loadSuggestions(): SuggestionEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SuggestionEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

interface SuggestionBubbleProps {
  darkMode: boolean;
}

export function SuggestionBubble({ darkMode }: SuggestionBubbleProps) {
  const [yPos, setYPos] = useState<number>(320);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<'suggestion' | 'bug' | 'feature'>('suggestion');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [sentViaEmail, setSentViaEmail] = useState(false);
  const [history, setHistory] = useState<SuggestionEntry[]>(loadSuggestions);

  const draggingRef = useRef(false);
  const movedRef = useRef(false);
  const startYRef = useRef(0);
  const startPosRef = useRef(320);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    draggingRef.current = true;
    movedRef.current = false;
    startYRef.current = e.clientY;
    startPosRef.current = yPos;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!draggingRef.current) return;
    const delta = e.clientY - startYRef.current;
    if (Math.abs(delta) > 5) movedRef.current = true;
    const maxY = Math.max(120, window.innerHeight - 96);
    const next = Math.min(maxY, Math.max(80, startPosRef.current + delta));
    setYPos(next);
  };

  const handlePointerUp = () => {
    if (draggingRef.current && !movedRef.current) {
      setOpen(true);
      setSent(false);
    }
    draggingRef.current = false;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed || sending) return;

    setSending(true);
    let emailed = false;

    const accessKey =
      import.meta.env.VITE_WEB3FORMS_ACCESS_KEY ||
      '051d02d5-c2d4-4978-92ae-0f72d1d0fc45';
    if (accessKey && accessKey !== 'YOUR_WEB3FORMS_ACCESS_KEY') {
      try {
        const res = await fetch('https://api.web3forms.com/submit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            access_key: accessKey,
            subject: `[SolfaCraft ${category.toUpperCase()}] New Feedback`,
            from_name: 'SolfaCraft App',
            category,
            message: trimmed,
          }),
        });
        if (res.ok) emailed = true;
      } catch {
        // Offline or network error — fall back to local save
      }
    }

    const entry: SuggestionEntry = {
      id: `sg_${Date.now()}`,
      category,
      message: trimmed,
      createdAt: new Date().toLocaleDateString(),
    };
    const next = [entry, ...history].slice(0, 20);
    setHistory(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    setMessage('');
    setSentViaEmail(emailed);
    setSent(true);
    setSending(false);
  };

  return (
    <>
      {/* Draggable Circular Bubble on Left Side */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        style={{ top: `${yPos}px` }}
        title="Drag up/down or tap to send a suggestion"
        aria-label="Suggestions and bug report"
        className="fixed left-3 z-40 w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/40 border-2 border-emerald-300/60 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing no-print"
      >
        <MessageSquarePlus className="w-5 h-5" />
      </button>

      {/* Suggestion Modal */}
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div
            className={`w-full max-w-md rounded-2xl border shadow-2xl overflow-hidden ${
              darkMode
                ? 'bg-[#111513] border-emerald-900/60 text-stone-100'
                : 'bg-white border-stone-200 text-stone-900'
            }`}
          >
            <div
              className={`flex items-center justify-between px-5 py-4 border-b ${
                darkMode
                  ? 'border-stone-800 bg-[#0B0F0D]'
                  : 'border-stone-200 bg-stone-50'
              }`}
            >
              <div>
                <h3 className="text-sm font-bold">Suggestion &amp; Bug Box</h3>
                <p
                  className={`text-[11px] ${
                    darkMode ? 'text-stone-400' : 'text-stone-500'
                  }`}
                >
                  Send feedback directly to KAKAO
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg hover:bg-stone-500/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {sent ? (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center gap-3 text-xs">
                  <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                  <span>
                    {sentViaEmail
                      ? 'Sent! Your feedback has been emailed to the KAKAO team.'
                      : 'Thank you! Your note has been saved and queued for review by the KAKAO team.'}
                  </span>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="flex gap-2">
                    {(
                      [
                        { id: 'suggestion', label: 'Suggestion' },
                        { id: 'bug', label: 'Report Bug' },
                        { id: 'feature', label: 'New Feature' },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setCategory(item.id)}
                        className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                          category === item.id
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : darkMode
                            ? 'border-stone-700 text-stone-300 hover:bg-stone-800'
                            : 'border-stone-200 text-stone-700 hover:bg-stone-50'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>

                  <textarea
                    rows={4}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Describe your idea or any error you noticed..."
                    className={`w-full px-3.5 py-2.5 text-xs rounded-xl border focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                      darkMode
                        ? 'bg-[#090B0A] border-stone-700 text-white placeholder-stone-500'
                        : 'bg-white border-stone-300 text-stone-900 placeholder-stone-400'
                    }`}
                  />

                  <button
                    type="submit"
                    disabled={sending}
                    className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> {sending ? 'Sending...' : 'Submit Feedback'}
                  </button>
                </form>
              )}

              {history.length > 0 && (
                <div
                  className={`pt-3 border-t ${
                    darkMode ? 'border-stone-800' : 'border-stone-200'
                  }`}
                >
                  <p
                    className={`text-[10px] font-semibold uppercase tracking-wider mb-2 ${
                      darkMode ? 'text-stone-400' : 'text-stone-500'
                    }`}
                  >
                    Recent Notes ({history.length})
                  </p>
                  <div className="max-h-28 overflow-y-auto space-y-2">
                    {history.slice(0, 4).map((entry) => (
                      <div
                        key={entry.id}
                        className={`p-2.5 rounded-lg text-[11px] border ${
                          darkMode
                            ? 'bg-[#090B0A] border-stone-800 text-stone-300'
                            : 'bg-stone-50 border-stone-200 text-stone-700'
                        }`}
                      >
                        <span className="font-semibold capitalize text-emerald-500 mr-1.5">
                          {entry.category}:
                        </span>
                        {entry.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
