import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  LayoutDashboard,
  BookOpen,
  Building2,
  Calculator,
  Zap,
  CandlestickChart,
  CornerDownLeft,
  X,
} from 'lucide-react';
import { cn } from '@/lib/cn';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  to: string;
  keywords: string;
}

const COMMANDS: CommandItem[] = [
  { id: 'hub', label: 'Overview', group: 'Core', to: '/', keywords: 'home dashboard streak calendar' },
  { id: 'qbank', label: 'Question Bank & AI Tutor', group: 'Core', to: '/questions', keywords: 'brainteasers probability calculus gemini' },
  { id: 'tracks', label: 'Company Tracks', group: 'Core', to: '/tracks', keywords: 'firms assessments tests' },
  { id: 'math', label: 'Execution Math', group: 'Drills', to: '/math-lab', keywords: 'mental arithmetic bot race speed math lab' },
  { id: 'seq', label: 'Pattern Lab', group: 'Drills', to: '/sequence-lab', keywords: 'number letter series patterns sequence' },
  { id: 'mako', label: 'Mako Trading Assessment', group: 'Company Tracks', to: '/tracks/mako', keywords: 'options volatility mcq' },
  { id: 'davinci', label: 'Da Vinci Trading Assessment', group: 'Company Tracks', to: '/tracks/davinci', keywords: 'derivatives logic mcq' },
  { id: 'maven', label: 'Maven Securities Assessment', group: 'Company Tracks', to: '/tracks/maven', keywords: 'numerical reasoning mcq' },
  { id: 'susq-qe', label: 'Susquehanna (SIG) QE', group: 'Company Tracks', to: '/tracks/susq_qe', keywords: 'quant estimations sig' },
  { id: 'susq-psa', label: 'Susquehanna (SIG) PSA', group: 'Company Tracks', to: '/tracks/susq_psa', keywords: 'problem solving sig' },
  { id: 'market', label: 'Market Making', group: 'Market Making', to: '/market', keywords: 'trading ev spread desk' },
  { id: 'mm-dice', label: 'Market Making — Dice', group: 'Market Making', to: '/market/dice', keywords: 'dice expected value bid ask' },
  { id: 'mm-cards', label: 'Market Making — Cards', group: 'Market Making', to: '/market/cards', keywords: 'cards suits red black ev' },
  { id: 'zapn', label: 'Zap-N Suite', group: 'Zap-N Suite', to: '/zap-n', keywords: 'optiver games battery cognitive' },
  { id: 'balloon', label: 'Balloon Game', group: 'Zap-N Suite', to: '/zap-n/balloon', keywords: 'risk reward pump' },
  { id: 'skyscraper', label: 'Skyscraper', group: 'Zap-N Suite', to: '/zap-n/skyscraper', keywords: 'tower planning moves' },
  { id: 'shapeshift', label: 'Shape Shift', group: 'Zap-N Suite', to: '/zap-n/shapeshift', keywords: 'rapid attention arrows' },
  { id: 'codecompare', label: 'Code Compare', group: 'Zap-N Suite', to: '/zap-n/codecompare', keywords: 'alphanumeric accuracy' },
  { id: 'pincode', label: 'Pin Code', group: 'Zap-N Suite', to: '/zap-n/pincode', keywords: 'memory digits recall' },
  { id: 'numberbox', label: 'Number Box', group: 'Zap-N Suite', to: '/zap-n/numberbox', keywords: 'mental math target 24' },
  { id: 'figureitout', label: 'Figure It Out', group: 'Zap-N Suite', to: '/zap-n/figureitout', keywords: 'inductive logic rules' },
  { id: 'theswitch', label: 'The Switch', group: 'Zap-N Suite', to: '/zap-n/theswitch', keywords: 'task switching' },
  { id: 'stockmaster', label: 'Stock Master', group: 'Zap-N Suite', to: '/zap-n/stockmaster', keywords: 'reaction timing clicks' },
];

function GroupIcon({ group }: { group: string }) {
  switch (group) {
    case 'Core':
      return <LayoutDashboard className="w-4 h-4 text-[var(--accent)]" />;
    case 'Company Tracks':
      return <Building2 className="w-4 h-4 text-[var(--tone-sky)]" />;
    case 'Market Making':
      return <CandlestickChart className="w-4 h-4 text-[var(--tone-emerald)]" />;
    case 'Zap-N Suite':
      return <Zap className="w-4 h-4 text-[var(--tone-amber)]" />;
    case 'Drills':
      return <Calculator className="w-4 h-4 text-[var(--tone-rose)]" />;
    default:
      return <BookOpen className="w-4 h-4 text-[var(--tone-violet)]" />;
  }
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return COMMANDS;
    return COMMANDS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
    );
  }, [query]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [open]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        navigate(filtered[selectedIndex].to);
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, selectedIndex, navigate, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] sm:pt-[12vh] bg-[var(--bg-overlay)] backdrop-blur-md p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Jump"
    >
      <div
        className="w-full max-w-lg rounded-2xl glass-modal overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a module, firm track, or Zap-N game..."
            className="w-full bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="sm:hidden min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
          <kbd className="hidden sm:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded-md bg-[var(--bg-inset)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--text-muted)]">
              No matching pages for &ldquo;{query}&rdquo;
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  navigate(item.to);
                  onClose();
                }}
                className={cn(
                  'w-full flex items-center justify-between rounded-xl px-3 py-2.5 min-h-[44px] text-left transition-colors cursor-pointer border',
                  idx === selectedIndex
                    ? 'bg-[var(--accent-soft)] text-[var(--text-primary)] border-[var(--accent-border)]'
                    : 'text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                )}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <GroupIcon group={item.group} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-medium truncate">{item.label}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">{item.group}</div>
                  </div>
                </div>
                {idx === selectedIndex && (
                  <CornerDownLeft className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                )}
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-inset)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
          <span>↑↓ Navigate · ↵ Open</span>
          <span className="font-editorial text-xs text-[var(--text-secondary)]">QuantQuest</span>
        </div>
      </div>
    </div>
  );
}
