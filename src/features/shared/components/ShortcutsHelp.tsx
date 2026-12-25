import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from './Dialog';

export const ShortcutsHelp = () => {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      if (e.isComposing || (target instanceof Element && target.closest('input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role="textbox"]'))) return;
      if (document.querySelector('dialog[open]') || e.defaultPrevented) return;
      if (e.key === '?' && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        setShow(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <Dialog open={show} label={t('common.shortcuts')} onClose={() => setShow(false)}>
      <div className="bg-brand-dark rounded-xl p-6 w-full max-w-sm relative shadow-[var(--shadow-floating)]">
        <button
          onClick={() => setShow(false)}
          className="absolute top-3 end-3 min-h-8 min-w-8 text-brand-muted hover:text-brand-accent transition-colors duration-150 text-lg leading-none"
          aria-label={t('common.close')}
        >
          ×
        </button>
        <h2 className="mb-4 pe-8 text-lg font-bold text-brand-accent">{t('common.shortcuts')}</h2>
        <ul className="space-y-2 text-sm">
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+1</span>
            <span className="text-brand-light">{t('nav.inventory')}</span>
          </li>
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+2</span>
            <span className="text-brand-light">{t('nav.pos')}</span>
          </li>
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+3</span>
            <span className="text-brand-light">{t('nav.purchases')}</span>
          </li>
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+4</span>
            <span className="text-brand-light">{t('nav.sales')}</span>
          </li>
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+5</span>
            <span className="text-brand-light">{t('nav.reports')}</span>
          </li>
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+6</span>
            <span className="text-brand-light">{t('nav.settings')}</span>
          </li>
          <li className="flex justify-between">
            <span className="text-brand-muted">Alt+7</span>
            <span className="text-brand-light">{t('nav.users')}</span>
          </li>
        </ul>
        <p className="text-xs text-brand-muted mt-4">{t('common.pressEsc')}</p>
      </div>
    </Dialog>
  );
};
