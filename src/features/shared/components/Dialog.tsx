import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface DialogProps {
  open: boolean;
  label: string;
  onClose: () => void;
  children: ReactNode;
  dismissible?: boolean;
  placement?: 'center' | 'drawer';
}

const dialogs: HTMLDialogElement[] = [];
let previousOverflow = '';
const focusSelector = 'a[href],button,input:not([type="hidden"]),select,textarea,[tabindex],[contenteditable="true"]';

const focusableElements = (dialog: HTMLDialogElement) =>
  Array.from(dialog.querySelectorAll<HTMLElement>(focusSelector)).filter(element => {
    if (element.matches(':disabled,[tabindex="-1"]') || element.closest('[hidden],[inert]')) return false;
    for (let node: HTMLElement | null = element; node && node !== dialog; node = node.parentElement) {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });

function OpenDialog({ label, onClose, children, dismissible = true, placement = 'center' }: Omit<DialogProps, 'open'>) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(onClose);
  const dismissibleRef = useRef(dismissible);
  useLayoutEffect(() => {
    closeRef.current = onClose;
    dismissibleRef.current = dismissible;
  }, [onClose, dismissible]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement : null;
    if (dialogs.length === 0) {
      previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    dialogs.push(dialog);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
    const focusInitial = () => {
      const elements = focusableElements(dialog);
      (elements.find(element => element.hasAttribute('data-dialog-autofocus')) ?? elements[0] ?? dialog).focus();
    };
    focusInitial();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (dialogs.at(-1) !== dialog) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (dismissibleRef.current) closeRef.current();
      } else if (event.key === 'Tab') {
        const elements = focusableElements(dialog);
        const first = elements[0];
        const last = elements.at(-1);
        if (!first || !last) {
          event.preventDefault();
          dialog.focus();
        } else if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const handleFocus = (event: FocusEvent) => {
      if (dialogs.at(-1) === dialog && !dialog.contains(event.target as Node)) focusInitial();
    };
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocus, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocus, true);
      const index = dialogs.indexOf(dialog);
      if (index >= 0) dialogs.splice(index, 1);
      if (typeof dialog.close === 'function' && dialog.open) dialog.close();
      else dialog.removeAttribute('open');
      if (dialogs.length === 0) document.body.style.overflow = previousOverflow;
      if (opener?.isConnected) opener.focus();
      else {
        const remaining = dialogs.at(-1);
        if (remaining) (focusableElements(remaining)[0] ?? remaining).focus();
        else document.getElementById('main-content')?.focus();
      }
    };
  }, []);

  return createPortal(
    <dialog
      ref={ref}
      aria-label={label}
      aria-modal="true"
      tabIndex={-1}
      className={`fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-transparent text-brand-light backdrop:bg-black/60 backdrop:backdrop-blur-sm open:flex ${placement === 'drawer' ? 'items-stretch justify-end p-0' : 'items-center justify-center p-4'}`}
      onCancel={event => {
        event.preventDefault();
        if (dialogs.at(-1) === ref.current && dismissible) onClose();
      }}
      onClick={event => {
        if (event.target === event.currentTarget && dialogs.at(-1) === ref.current && dismissible) onClose();
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

export function Dialog({ open, ...props }: DialogProps) {
  return open ? <OpenDialog {...props} /> : null;
}
