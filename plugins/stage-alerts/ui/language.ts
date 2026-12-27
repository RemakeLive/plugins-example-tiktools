const labels: Record<string, string> = {
  gift: 'Regalo', follow: 'Seguidor', chat: 'Chat', winner: 'Ganador',
  mint: 'Menta', gold: 'Dorado', pink: 'Rosa',
  rise: 'Subir', fade: 'Fundido', none: 'Ninguno',
  left: 'Izquierda', top: 'Arriba', right: 'Derecha',
};

export function text(english: string, spanish: string) {
  return document.documentElement.lang === 'es' ? spanish : english;
}

export function choice(value: string) {
  return text(value, labels[value] ?? value);
}

export function localize(language: string) {
  document.documentElement.lang = /^es(?:-|$)/i.test(language) ? 'es' : 'en';
  for (const node of document.querySelectorAll<HTMLElement>('[data-es]')) {
    node.dataset.en ??= node.textContent ?? '';
    node.textContent = text(node.dataset.en, node.dataset.es ?? '');
  }
  document.querySelector('#projects')?.setAttribute('aria-label', text('Projects', 'Proyectos'));
  document.querySelector('section')?.setAttribute('aria-label', text('Stage preview', 'Vista previa'));
  // Localize only enum controls. A project ID or viewer message is never a translation key.
  for (const node of document.querySelectorAll<HTMLOptionElement>('#editor option')) {
    if (Object.hasOwn(labels, node.value)) node.text = choice(node.value);
  }
}
