// Desktop shell only: on Cloudflare Access's sign-in page, submit the one-time PIN as soon as 6 digits are typed or pasted.
// Runs on every page the window loads, so it does nothing outside *.cloudflareaccess.com.
(() => {
  if (!location.hostname.endsWith('.cloudflareaccess.com')) return;
  const codeOf = (form) =>
    [...form.querySelectorAll('input')]
      .filter((i) => !i.hidden && i.type !== 'hidden' && i.type !== 'email' && i.name !== 'email')
      .map((i) => i.value.trim()).join('');
  addEventListener('input', (e) => {
    const form = e.target && e.target.form;
    if (!form || form.dataset.tgSent || !/^\d{6}$/.test(codeOf(form))) return;
    form.dataset.tgSent = '1';
    setTimeout(() => (form.requestSubmit ? form.requestSubmit() : form.submit()), 150);
  }, true);
})();
