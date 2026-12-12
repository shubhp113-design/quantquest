import { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { TerminalShell } from '@/components/layout/TerminalShell';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { HubPage } from '@/pages/HubPage';

const QuestionBankPage = lazy(() =>
  import('@/pages/QuestionBankPage').then((m) => ({ default: m.QuestionBankPage }))
);
const FirmTracksPage = lazy(() =>
  import('@/pages/FirmTracksPage').then((m) => ({ default: m.FirmTracksPage }))
);
const FirmQuizPage = lazy(() =>
  import('@/pages/FirmQuizPage').then((m) => ({ default: m.FirmQuizPage }))
);
const MathLabPage = lazy(() =>
  import('@/pages/MathLabPage').then((m) => ({ default: m.MathLabPage }))
);
const SequenceLabPage = lazy(() =>
  import('@/pages/SequenceLabPage').then((m) => ({ default: m.SequenceLabPage }))
);
const MarketSuitePage = lazy(() =>
  import('@/pages/MarketSuitePage').then((m) => ({ default: m.MarketSuitePage }))
);
const MarketDicePage = lazy(() =>
  import('@/pages/MarketDicePage').then((m) => ({ default: m.MarketDicePage }))
);
const MarketCardsPage = lazy(() =>
  import('@/pages/MarketCardsPage').then((m) => ({ default: m.MarketCardsPage }))
);
const ZapNSuitePage = lazy(() =>
  import('@/pages/ZapNSuitePage').then((m) => ({ default: m.ZapNSuitePage }))
);
const BalloonGamePage = lazy(() =>
  import('@/pages/zapn/BalloonGamePage').then((m) => ({ default: m.BalloonGamePage }))
);
const SkyscraperGamePage = lazy(() =>
  import('@/pages/zapn/SkyscraperGamePage').then((m) => ({ default: m.SkyscraperGamePage }))
);
const ShapeShiftGamePage = lazy(() =>
  import('@/pages/zapn/ShapeShiftGamePage').then((m) => ({ default: m.ShapeShiftGamePage }))
);
const CodeCompareGamePage = lazy(() =>
  import('@/pages/zapn/CodeCompareGamePage').then((m) => ({ default: m.CodeCompareGamePage }))
);
const PincodeGamePage = lazy(() =>
  import('@/pages/zapn/PincodeGamePage').then((m) => ({ default: m.PincodeGamePage }))
);
const NumberBoxGamePage = lazy(() =>
  import('@/pages/zapn/NumberBoxGamePage').then((m) => ({ default: m.NumberBoxGamePage }))
);
const FigureItOutGamePage = lazy(() =>
  import('@/pages/zapn/FigureItOutGamePage').then((m) => ({ default: m.FigureItOutGamePage }))
);
const TheSwitchGamePage = lazy(() =>
  import('@/pages/zapn/TheSwitchGamePage').then((m) => ({ default: m.TheSwitchGamePage }))
);
const StockMasterGamePage = lazy(() =>
  import('@/pages/zapn/StockMasterGamePage').then((m) => ({ default: m.StockMasterGamePage }))
);

function ModuleLoader() {
  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center gap-3">
      <div className="w-8 h-8 rounded-full border-2 border-slate-800 border-t-sky-400 animate-spin" />
      <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-slate-500">
        Loading Module...
      </span>
    </div>
  );
}

export default function App() {
  return (
    <TerminalShell>
      <ErrorBoundary>
        <Suspense fallback={<ModuleLoader />}>
          <Routes>
            <Route path="/" element={<HubPage />} />
            <Route path="/questions" element={<QuestionBankPage />} />
            <Route path="/tracks" element={<FirmTracksPage />} />
            <Route path="/tracks/:firmId" element={<FirmQuizPage />} />
            <Route path="/math-lab" element={<MathLabPage />} />
            <Route path="/sequence-lab" element={<SequenceLabPage />} />
            <Route path="/market" element={<MarketSuitePage />} />
            <Route path="/market/dice" element={<MarketDicePage />} />
            <Route path="/market/cards" element={<MarketCardsPage />} />
            <Route path="/zap-n" element={<ZapNSuitePage />} />
            <Route path="/zap-n/balloon" element={<BalloonGamePage />} />
            <Route path="/zap-n/skyscraper" element={<SkyscraperGamePage />} />
            <Route path="/zap-n/shapeshift" element={<ShapeShiftGamePage />} />
            <Route path="/zap-n/codecompare" element={<CodeCompareGamePage />} />
            <Route path="/zap-n/pincode" element={<PincodeGamePage />} />
            <Route path="/zap-n/numberbox" element={<NumberBoxGamePage />} />
            <Route path="/zap-n/figureitout" element={<FigureItOutGamePage />} />
            <Route path="/zap-n/theswitch" element={<TheSwitchGamePage />} />
            <Route path="/zap-n/stockmaster" element={<StockMasterGamePage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </TerminalShell>
  );
}
