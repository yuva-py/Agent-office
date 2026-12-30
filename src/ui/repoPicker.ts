import type { RepoSource } from '../source/repositories';
import type { RepoPickerView } from '../state/repoPicker';

export function mountRepoPicker(
  document: Document,
  createSource: (show: (view: RepoPickerView | null) => void) => RepoSource,
): void {
  const selectEl = document.getElementById('repo-select') as HTMLSelectElement;
  const checkBtn = document.getElementById('repo-check') as HTMLElement;
  const messageEl = document.getElementById('repo-message') as HTMLElement;
  const linksEl = document.getElementById('repo-links') as HTMLElement;

  function option(value: string, label: string): HTMLOptionElement {
    const el = document.createElement('option');
    el.value = value;
    el.textContent = label;
    return el;
  }

  function linkItem({ label, url }: { label: string; url: string }) {
    const link = document.createElement('a');
    link.href = url;
    link.textContent = label;
    if (url.startsWith('https:')) {
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent += ' (opens in a new tab)';
    }
    const item = document.createElement('li');
    item.append(link);
    return item;
  }

  const source = createSource((view) => {
    const options = view?.options ?? [];
    const prompt =
      options.length > 0 ? 'Choose a repository' : 'Nothing to choose';
    selectEl.replaceChildren(
      option('', view ? prompt : 'Checking…'),
      ...options.map((name) => option(name, name)),
    );
    selectEl.value = view?.selected ?? '';
    selectEl.disabled = options.length === 0;
    messageEl.textContent = view?.message ?? 'Checking your repositories…';
    linksEl.replaceChildren(...(view?.links ?? []).map(linkItem));
  });

  selectEl.addEventListener('change', () => source.choose(selectEl.value));
  checkBtn.addEventListener('click', () => void source.check());
  void source.check();
}
