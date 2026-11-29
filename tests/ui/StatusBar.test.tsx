// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusBar } from '../../src/ui/StatusBar';

describe('StatusBar accessible switch', () => {
  afterEach(() => {
    render(null, document.body);
  });

  it('renders role="switch" with aria-checked and toggles on click / keyboard activation', () => {
    const onToggle = vi.fn();
    render(
      <StatusBar
        nanoState="available"
        downloadProgress={null}
        isOnline={true}
        neverLeaveDevice={false}
        onDownloadNano={vi.fn()}
        onToggleNeverLeave={onToggle}
        onClearSession={vi.fn()}
      />,
      document.body,
    );

    const switchBtn = document.querySelector('[role="switch"]');
    expect(switchBtn).not.toBeNull();
    expect(switchBtn?.getAttribute('aria-checked')).toBe('false');
    expect(switchBtn?.tagName).toBe('BUTTON');

    (switchBtn as HTMLButtonElement).click();
    expect(onToggle).toHaveBeenCalledWith(true);
  });
});
