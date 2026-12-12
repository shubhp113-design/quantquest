import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  LayoutDashboard,
  BookOpen,
  Building2,
  Calculator,
  Binary,
  Zap,
  CandlestickChart,
  CornerDownLeft,
} from 'lucide-react';
import { cn } from '@/lib/cn';

interface CommandItem {
  id: string;
  label: string;
  group: string;
  to: string;
  keywords: string;
  code: string;
}

const COMMANDS: CommandItem[] = [
  { id: 'hub', label: 'Desk Overview', group: 'Core', to: '/', keywords: 'home dashboard streak calendar', code: 'HUB' },
  { id: 'qbank', label: 'Question Bank & AI Tutor', group: 'Core', to: '/questions', keywords: 'brainteasers probability calculus gemini', code: 'QBK' },
  { id: 'tracks', label: 'Company Tracks', group: 'Core', to: '/tracks', keywords: 'firms assessments tests', code: 'TRK' },
  { id: 'math', label: 'Execution Math (Math Lab)', group: 'Drills', to: '/math-lab', keywords: 'mental arithmetic bot race speed', code: 'MTH' },
  { id: 'seq', label: 'Pattern Recognition (Sequence Lab)', group: 'Drills', to: '/sequence-lab', keywords: 'number letter series patterns', code: 'SEQ' },
  { id: 'mako', label: 'Mako Trading Assessment', group: 'Company Tracks', to: '/tracks/mako', keywords: 'options volatility mcq', code: 'MAKO' },
  { id: 'davinci', label: 'Da Vinci Trading Assessment', group: 'Company Tracks', to: '/tracks/davinci', keywords: 'derivatives logic mcq', code: 'DVNC' },
  { id: 'maven', label: 'Maven Securities Assessment', group: 'Company Tracks', to: '/tracks/maven', keywords: 'numerical reasoning mcq', code: 'MAVN' },
  { id: 'susq-qe', label: 'Susquehanna (SIG) QE', group: 'Company Tracks', to: '/tracks/susq_qe', keywords: 'quant estimations sig', code: 'SIG-Q' },
  { id: 'susq-psa', label: 'Susquehanna (SIG) PSA', group: 'Company Tracks', to: '/tracks/susq_psa', keywords: 'problem solving sig', code: 'SIG-P' },
  { id: 'market', label: 'Market Making Desk', group: 'Market Making', to: '/market', keywords: 'trading ev spread', code: 'MKT' },
  { id: 'mm-dice', label: 'Market Making — Dice', group: 'Market Making', to: '/market/dice', keywords: 'dice expected value bid ask', code: 'DICE' },
  { id: 'mm-cards', label: 'Market Making — Cards', group: 'Market Making', to: '/market/cards', keywords: 'cards suits red black ev', code: 'CARD' },
  { id: 'zapn', label: 'Zap-N Cognitive Suite', group: 'Zap-N Suite', to: '/zap-n', keywords: 'optiver games battery', code: 'ZAP' },
  { id: 'balloon', label: 'Balloon Game', group: 'Zap-N Suite', to: '/zap-n/balloon', keywords: 'risk reward pump', code: 'Z-01' },
  { id: 'skyscraper', label: 'Skyscraper', group: 'Zap-N Suite', to: '/zap-n/skyscraper', keywords: 'tower planning moves', code: 'Z-02' },
  { id: 'shapeshift', label: 'Shape Shift', group: 'Zap-N Suite', to: '/zap-n/shapeshift', keywords: 'rapid attention arrows', code: 'Z-03' },
  { id: 'codecompare', label: 'Code Compare', group: 'Zap-N Suite', to: '/zap-n/codecompare', keywords: 'alphanumeric accuracy', code: 'Z-04' },
  { id: 'pincode', label: 'Pin Code', group: 'Zap-N Suite', to: '/zap-n/pincode', keywords: 'memory digits recall', code: 'Z-05' },
  { id: 'numberbox', label: 'Number Box', group: 'Zap-N Suite', to: '/zap-n/numberbox', keywords: 'mental math target 24', code: 'Z-06' },
  { id: 'figureitout', label: 'Figure It Out', group: 'Zap-N Suite', to: '/zap-n/figureitout', keywords: 'inductive logic rules', code: 'Z-07' },
  { id: 'theswitch', label: 'The Switch', group: 'Zap-N Suite', to: '/zap-n/theswitch', keywords: 'task switching', code: 'Z-08' },
  { id: 'stockmaster', label: 'Stock Master', group: 'Zap-N Suite', to: '/zap-n/stockmaster', keywords: 'reaction timing clicks', code: 'Z-09' },
];

function GroupIcon({ group }: { group: string }) {
  switch (group) {
    case 'Core':
      return <LayoutDashboard className="w-3.5 h-3.5 text-sky-400" />;
    case 'Company Tracks':
      return <Building2 className="w-3.5 h-3.5 text-indigo-400" />;
    case 'Market Making':
      return <CandlestickChart className="w-3.5 h-3.5 text-emerald-400" />;
    case 'Zap-N Suite':
      return <Zap className="w-3.5 h-3.5 text-amber-400" />;
    case 'Drills':
      return <Calculator className="w-3.5 h-3.5 text-rose-400" />;
    default:
      return <BookOpen className="w-3.5 h-3.5 text-violet-400" />;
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
        item.keywords.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q)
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
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-[#06090f]/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#0c121e] border border-slate-700/90 shadow-[0_24px_80px_rgba(0,0,0,0.75)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-800">
          <Search className="w-4 h-4 text-sky-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to module, firm track, or Zap-N game..."
            className="w-full bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-slate-400">
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs font-mono text-slate-500">
              No matching terminal module for &ldquo;{query}&rdquo;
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
                  'w-full flex items-center justify-between rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer',
                  idx === selectedIndex
                    ? 'bg-sky-500/15 text-slate-50 border border-sky-500/30'
                    : 'text-slate-300 border border-transparent hover:bg-slate-800/60'
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <GroupIcon group={item.group} />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{item.label}</div>
                    <div className="text-[10px] text-slate-500">{item.group}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-[10px] text-slate-500">{item.code}</span>
                  {idx === selectedIndex && <CornerDownLeft className="w-3.5 h-3.5 text-sky-400" />}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-800 bg-[#080d16] flex items-center justify-between text-[10px] font-mono text-slate-500">
          <span className="flex items-center gap-1.5">
            <Binary className="w-3 h-3 text-slate-600" />
            ↑↓ Navigate · ↵ Open
          </span>
          <span>QUANTQUEST COMMAND</span>
        </div>
      </div>
    </div>
  );
}
