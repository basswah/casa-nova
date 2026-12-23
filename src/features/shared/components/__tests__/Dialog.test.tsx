import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { Dialog } from '../Dialog';
import { ShortcutsHelp } from '../ShortcutsHelp';

function NestedDialogs() {
  const [outer, setOuter] = useState(false);
  const [inner, setInner] = useState(false);
  return <>
    <button onClick={() => setOuter(true)}>Open invoice</button>
    <Dialog open={outer} label="Invoice" onClose={() => setOuter(false)}>
      <button onClick={() => setInner(true)}>Add product</button>
      <button onClick={() => setOuter(false)}>Close invoice</button>
      <Dialog open={inner} label="Product" onClose={() => setInner(false)}>
        <input aria-label="Name" />
        <button onClick={() => setInner(false)}>Save product</button>
      </Dialog>
    </Dialog>
  </>;
}

describe('dialog keyboard behavior', () => {
  it('traps focus in the top dialog and restores it on Escape', async () => {
    const user = userEvent.setup();
    render(<NestedDialogs />);
    const opener = screen.getByRole('button', { name: 'Open invoice' });
    await user.click(opener);
    const add = screen.getByRole('button', { name: 'Add product' });
    expect(add).toHaveFocus();
    await user.click(add);
    const name = screen.getByRole('textbox', { name: 'Name' });
    const save = screen.getByRole('button', { name: 'Save product' });
    expect(name).toHaveFocus();
    await user.tab({ shift: true });
    expect(save).toHaveFocus();
    await user.tab();
    expect(name).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Product' })).not.toBeInTheDocument();
    expect(add).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(opener).toHaveFocus();
  });

  it('allows question marks in search and opens help outside inputs', async () => {
    const user = userEvent.setup();
    render(<><input aria-label="Search" /><button>Outside</button><ShortcutsHelp /></>);
    await user.type(screen.getByRole('textbox', { name: 'Search' }), '?');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Outside' }));
    await user.keyboard('?');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus();
  });

  it('moves focus to the main content when the opener is removed', async () => {
    function RemovedOpener() {
      const [opened, setOpened] = useState(false);
      const [removed, setRemoved] = useState(false);
      return <main id="main-content" tabIndex={-1}>
        {!removed && <button onClick={() => { setOpened(true); setRemoved(true); }}>Open</button>}
        <Dialog open={opened} label="Confirm" onClose={() => setOpened(false)}>
          <button onClick={() => setOpened(false)}>Done</button>
        </Dialog>
      </main>;
    }
    const user = userEvent.setup();
    render(<RemovedOpener />);
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await user.keyboard('{Escape}');
    expect(document.getElementById('main-content')).toHaveFocus();
  });
});
