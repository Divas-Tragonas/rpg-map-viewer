'use client';
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { C, tint } from '@/constants';
import { SwordsIcon, ScrollIcon, MapIcon, DoorIcon } from '@/components/icons';
import { useCompactLayout } from '@/hooks/useCompact';

// v5.89: icones vectorials com al DM (abans emojis) i fora les entrades «aviat» que no feien res.
const NAV_ITEMS = [
  { href: '/admin/enemics', label: 'Enemics', Icon: SwordsIcon },
  { href: '/admin/personatges', label: 'Personatges', Icon: ScrollIcon },
];

export function AdminSidebar() {
  const pathname = usePathname();
  const router = useRouter();

  const compact = useCompactLayout();
  // Mòbil (v6.05): la barra s'amaga en lliscar cap avall i torna en lliscar cap amunt (com Safari).
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!compact) return;
    const el = document.querySelector('.adm-main');
    if (!el) return;
    let last = el.scrollTop;
    const onScroll = () => {
      const y = el.scrollTop, dy = y - last;
      if (Math.abs(dy) < 6) return;
      setHidden(dy > 0 && y > 40 && y + el.clientHeight < el.scrollHeight - 4);
      last = y;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [compact, pathname]);

  function handleLogout() {
    document.cookie = 'admin_token=; path=/; max-age=0; samesite=strict';
    router.push('/admin/login');
  }

  // Mòbil (v5.95): barra de pestanyes a baix, com les apps d'iPhone (icona a sobre del nom).
  if (compact) {
    const tab = (active: boolean): React.CSSProperties => ({
      flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
      minHeight: 46, padding: '5px 0 3px', fontSize: 10, fontWeight: 600, textDecoration: 'none',
      color: active ? C.accent : C.dim, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit',
    });
    return (
      <nav aria-label="Back office" style={{
        position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 40,
        display: 'flex', background: tint(C.panel, 0.94), backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
        borderTop: `1px solid ${C.border}`, paddingBottom: 'env(safe-area-inset-bottom)',
        transform: hidden ? 'translateY(100%)' : 'none', transition: 'transform .22s ease',
      }}>
        {NAV_ITEMS.map(item => {
          const active = pathname.startsWith(item.href);
          return (
            <Link key={item.href} href={item.href} aria-current={active ? 'page' : undefined} style={tab(active)}>
              <item.Icon size={22} />{item.label}
            </Link>
          );
        })}
        <Link href="/" style={tab(false)}><MapIcon size={22} />Vista DM</Link>
        <button type="button" onClick={handleLogout} style={tab(false)}><DoorIcon size={22} />Sortir</button>
      </nav>
    );
  }

  return (
    <aside style={{
      width: 200,
      background: C.panel,
      borderRight: `1px solid ${C.border}`,
      display: 'flex',
      flexDirection: 'column',
      flexShrink: 0,
    }}>
      <div style={{ padding: '20px 16px 12px', borderBottom: `1px solid ${C.border}` }}>
        <div style={{ fontSize: 10, fontWeight: 700, color: C.accent, letterSpacing: '0.15em', textTransform: 'uppercase' }}>
          Back Office
        </div>
        <div style={{ fontSize: 13, color: C.bright, fontWeight: 600, marginTop: 3 }}>
          RPG Map Viewer
        </div>
      </div>

      <nav style={{ flex: 1, padding: '8px 0' }}>
        {NAV_ITEMS.map(item => {
          const active = pathname.startsWith(item.href);
          return (
            <div key={item.href} style={{ position: 'relative' }}>
                <Link href={item.href} style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '9px 16px',
                  color: active ? C.bright : C.text,
                  fontSize: 13,
                  textDecoration: 'none',
                  background: active ? `${C.accent}18` : 'transparent',
                  borderRight: active ? `2px solid ${C.accent}` : '2px solid transparent',
                  transition: 'background 0.15s',
                }}>
                  <span style={{ display: 'flex', color: active ? C.accent : C.dim }}><item.Icon size={15} /></span>
                  {item.label}
                </Link>
            </div>
          );
        })}
      </nav>

      <div style={{ padding: '12px 16px', borderTop: `1px solid ${C.border}` }}>
        <Link href="/" style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          color: C.dim,
          fontSize: 11,
          textDecoration: 'none',
          marginBottom: 8,
        }}>
          ← Vista DM
        </Link>
        <button
          onClick={handleLogout}
          style={{
            width: '100%',
            padding: '7px 0',
            border: `1px solid ${C.border}`,
            borderRadius: 6,
            background: 'transparent',
            color: C.dim,
            fontSize: 11,
            cursor: 'pointer',
          }}
        >
          Tancar sessió
        </button>
      </div>
    </aside>
  );
}
