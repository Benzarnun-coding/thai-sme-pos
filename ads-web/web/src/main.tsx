import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { BotKbApp } from './BotKbPage.tsx';
import { CatalogApp } from './CatalogPage.tsx';
import { GoSellApp } from './GoSellPage.tsx';
import { OrdersApp } from './OrdersPage.tsx';
import { RequestsApp } from './RequestsPage.tsx';
import { BrainApp } from './BrainPage.tsx';
import { SubstitutesApp } from './SubstitutesPage.tsx';
import { ProfitApp } from './ProfitPage.tsx';
import { SkuProfitApp } from './SkuProfitPage.tsx';
import { StockApp } from './StockPage.tsx';
import { StudioApp } from './StudioPage.tsx';
import { TrainApp } from './TrainPage.tsx';
import { SetsApp } from './SetsPage.tsx';
import { ProductionApp } from './ProductionPage.tsx';
import { TodoApp } from './TodoPage.tsx';
import { UnitsApp } from './UnitsPage.tsx';
import { UiProvider } from './ui.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiProvider>
      {/^\/studio\/sets\/?$/.test(location.pathname) ? <SetsApp /> : /^\/studio\/posts\/?$/.test(location.pathname) ? <StudioApp /> : /^\/studio\/train\/?$/.test(location.pathname) ? <TrainApp /> : /^\/studio\/?$/.test(location.pathname) ? <StudioApp /> : /^\/botkb\/?$/.test(location.pathname) ? <BotKbApp /> : /^\/requests\/?$/.test(location.pathname) ? <RequestsApp /> : /^\/brain\/?$/.test(location.pathname) ? <BrainApp /> : /^\/substitutes\/?$/.test(location.pathname) ? <SubstitutesApp /> : /^\/gosell\/?$/.test(location.pathname) ? <GoSellApp /> : /^\/catalog\/orders\/?$/.test(location.pathname) ? <OrdersApp /> : /^\/catalog\/sales\/?$/.test(location.pathname) ? <UnitsApp /> : /^\/catalog\/todo\/?$/.test(location.pathname) ? <TodoApp /> : /^\/catalog\/production\/?$/.test(location.pathname) ? <ProductionApp /> : /^\/catalog\/profit\/sku\/?$/.test(location.pathname) ? <SkuProfitApp /> : /^\/catalog\/profit\/?$/.test(location.pathname) ? <ProfitApp /> : /^\/catalog\/stock\/?$/.test(location.pathname) ? <StockApp /> : /^\/catalog\/?$/.test(location.pathname) ? <CatalogApp /> : <App />}
    </UiProvider>
  </StrictMode>,
);
