import { AdminSidebar } from '@/components/admin/AdminSidebar';

export const metadata = { title: 'Back Office — RPG Map Viewer' };

/**
 * Estils del back office que depenen de l'amplada (v5.95). Els estils inline no poden fer
 * media queries: aquí hi ha les classes `adm-*` que fan servir les pàgines. Al mòbil (≤ 760 px,
 * referència: iPhone 17, 402×874) el lateral passa a barra de pestanyes a baix, els diàlegs
 * ocupen tota la pantalla, les graelles de camps tenen menys columnes i els camps són de 16 px
 * (amb menys, l'iPhone fa zoom en tocar-los).
 */
const CSS = `
.adm-root{position:fixed;inset:0;display:flex;font-family:system-ui,sans-serif;background:#0d1117;color:#c9d1d9}
.adm-main{flex:1;min-height:0;overflow-y:auto;padding:24px 28px}
@media (max-width:760px){
  .adm-root{flex-direction:column-reverse}
  .adm-main{padding:max(16px,env(safe-area-inset-top)) 14px 20px;-webkit-overflow-scrolling:touch}
  .adm-root input:not([type=checkbox]):not([type=color]),.adm-root select,.adm-root textarea{font-size:16px!important}
  .adm-overlay{display:block!important;padding:0!important;overflow-y:auto!important}
  .adm-sheet{width:100%!important;max-width:100%!important;min-height:100%;max-height:none!important;overflow:visible!important;border-radius:0!important;border:none!important;
    padding:max(16px,env(safe-area-inset-top)) 16px 0!important}
  .adm-sheet-foot{position:sticky;bottom:0;z-index:2;background:#161b22;margin:8px -16px 0!important;
    padding:12px 16px calc(12px + env(safe-area-inset-bottom));border-top:1px solid #21262d}
  .adm-sheet-foot button{flex:1;min-height:44px}
  .adm-g2{grid-template-columns:1fr!important}
  .adm-g4{grid-template-columns:repeat(2,1fr)!important}
  .adm-g8{grid-template-columns:repeat(4,1fr)!important}
  .adm-g6{grid-template-columns:repeat(3,1fr)!important}
  .adm-attack{grid-template-columns:repeat(3,1fr)!important;padding:8px;border:1px solid #21262d;border-radius:8px}
  .adm-attack>:first-child{grid-column:1/-1}
  .adm-fold>summary::-webkit-details-marker{display:none}
  .adm-fold[open] .adm-fold-arrow{transform:rotate(90deg)}
  .adm-fold-arrow{display:inline-block;transition:transform .15s}
  .adm-main{padding-bottom:calc(76px + env(safe-area-inset-bottom))!important}
  .adm-wrap{flex-wrap:wrap}
  .adm-desk{display:none!important}
}
`;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="adm-root">
      <style>{CSS}</style>
      <AdminSidebar />
      <main className="adm-main">
        {children}
      </main>
    </div>
  );
}
