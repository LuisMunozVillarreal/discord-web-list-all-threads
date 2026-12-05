const field = document.querySelector('input');
const status = document.querySelector('[role=status]');

document.querySelector('form').addEventListener('submit', async event => {
  event.preventDefault();
  const bearer = field.value.trim();
  field.value = '';
  if (!bearer || /\s/.test(bearer)) {
    status.textContent = 'Enter a bearer without spaces.';
    return;
  }
  try {
    await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    await chrome.storage.session.set({ bearer });
    status.textContent = 'Paired for this browser session.';
  } catch { status.textContent = 'Could not save pairing.'; }
});
document.querySelector('#forget').addEventListener('click', async () => {
  field.value = '';
  try {
    await chrome.storage.session.remove('bearer');
    status.textContent = 'Pairing removed.';
  } catch { status.textContent = 'Could not remove pairing.'; }
});
