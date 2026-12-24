import '../test/configureTesting';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { Pill } from './Pill';
import { CHECK_THIS, POSSIBLE_DUPLICATE } from './pills';

describe('Pill', () => {
  it('renders its words from a spec or children', () => {
    render(
      <>
        <Pill spec={{ tone: 'amber', label: 'Needs confirmation' }} />
        <Pill tone="blue">+ Added</Pill>
      </>,
    );
    expect(screen.getByText('Needs confirmation')).toBeInTheDocument();
    expect(screen.getByText('+ Added')).toBeInTheDocument();
  });

  it('the shared pills say what they mean in words', () => {
    expect(POSSIBLE_DUPLICATE).toEqual({ tone: 'red', label: 'Possible duplicate ingredient' });
    expect(CHECK_THIS).toEqual({ tone: 'check', label: 'Check this' });
  });
});

describe('Button', () => {
  it('calls onClick when pressed', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('is disabled and busy while loading, and ignores clicks', async () => {
    const onClick = vi.fn();
    render(
      <Button onClick={onClick} loading>
        Save
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders a link when given `to`', () => {
    render(
      <MemoryRouter>
        <Button to="/visit">Prepare for the visit</Button>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Prepare for the visit' })).toHaveAttribute('href', '/visit');
  });
});

describe('Dialog', () => {
  const parts = () => {
    const dialog = screen.getByRole('dialog', { name: 'Title' });
    return {
      dialog,
      header: dialog.querySelector<HTMLElement>('[data-dialog-header]')!,
      body: dialog.querySelector<HTMLElement>('[data-dialog-body]')!,
      footer: dialog.querySelector<HTMLElement>('[data-dialog-footer]')!,
    };
  };

  it('by default keeps the description under the title, above the scrolling body', () => {
    render(
      <Dialog open onClose={() => {}} title="Title" description="What this is for." footer={<button type="button">Go</button>}>
        <p>Body</p>
      </Dialog>,
    );
    const { dialog, header, body, footer } = parts();
    expect(dialog).toHaveAccessibleDescription('What this is for.');
    expect(header).toHaveTextContent('What this is for.');
    expect(body).not.toHaveTextContent('What this is for.');
    expect(body).toHaveClass('overflow-y-auto');
    expect(footer).toHaveTextContent('Go');
  });

  it('with scrollDescription, the description scrolls with the body between a short header and the footer', async () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Title" description="What this is for." footer={<button type="button">Go</button>} scrollDescription>
        <p>Body</p>
      </Dialog>,
    );
    const { dialog, header, body, footer } = parts();
    expect(dialog).toHaveAccessibleDescription('What this is for.');
    expect(header).toHaveTextContent(/^Title$/);
    expect(body).toHaveTextContent('What this is for.Body');
    expect(body).toHaveClass('overflow-y-auto', 'min-h-0', 'flex-1');
    expect(body).not.toContainElement(screen.getByRole('button', { name: 'Go' }));
    expect(footer).toContainElement(screen.getByRole('button', { name: 'Go' }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });
});
