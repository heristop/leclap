// Upload a committed evidence video as a GitHub attachment and return its `user-attachments` URL, the only kind of
// video link GitHub plays inline. Run it in the PR's own page, in the user's logged-in browser, through the agent's
// browser tool (Claude in Chrome's JavaScript tool, or the equivalent in Codex). There is no API for these uploads:
// it has to be the user's session.
//
// The page fetches the .mp4 from its pinned raw.githubusercontent.com URL (public, CORS-open), so the browser tool
// needs no access to local files. It hands the file to the PR's comment box, waits for GitHub to insert the
// attachment link, reads it, then restores the box: nothing is posted. The caller then writes the URL into the
// description with `gh pr edit`.
//
// Works on both PR pages:
// - the classic one: the comment form has its own file input, fed the way a drag-and-drop does;
// - the new one (the "Preview" PR experience): the composer renders only once scrolled into view, has a generated
//   id and no file input, but uploads a pasted file. So the script scrolls to the bottom first, then pastes.
//
// Usage: paste this file, then either
//   await attachVideo('https://raw.githubusercontent.com/heristop/leclap/<full-sha>/.github/pr-media/<slug>/evidence.mp4')
// or, when the browser tool times out a single call before the upload ends (around 45 s), start it and poll:
//   startAttachVideo('<raw-url>')   // returns at once
//   attachVideoResult()             // 'pending', the URL, or 'error: …'

const ATTACHMENT = /https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+/;
const TIMEOUT_MS = 150_000;
const COMPOSER_WAIT_MS = 10_000;
const HAND_WAIT_MS = 8_000;

function pause(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function visibleComposer() {
  const classic =
    document.querySelector('#new_comment_field') ?? document.querySelector('textarea[name="comment[body]"]');

  if (classic && classic.offsetParent !== null) return classic;

  const visible = [...document.querySelectorAll('textarea')].filter((field) => field.offsetParent !== null);
  // The new page's composer says "Leave a comment"; other textareas can flash up while the timeline renders.
  const composer = visible.findLast((field) => /comment/i.test(field.placeholder));

  return composer ?? visible.at(-1) ?? null;
}

// The new PR page renders its composer lazily, at the bottom of the timeline.
async function commentBox(deadline = Date.now() + COMPOSER_WAIT_MS) {
  const box = visibleComposer();

  if (box) return box;

  if (Date.now() > deadline) throw new Error('No comment box on this page: open the PR conversation, logged in.');

  window.scrollTo(0, document.body.scrollHeight);
  await pause(500);

  return commentBox(deadline);
}

async function fetchVideo(rawUrl, name) {
  const response = await fetch(rawUrl);

  if (!response.ok) throw new Error(`Fetching ${rawUrl} failed: ${response.status}. Is the commit pushed?`);

  const transfer = new DataTransfer();

  transfer.items.add(new File([await response.blob()], name, { type: 'video/mp4' }));

  return transfer;
}

// The editor's own file input when it has one (the classic page); a paste otherwise (both pages upload a pasted file).
function hand(box, transfer) {
  const scope = box.closest('form, file-attachment, [class*="MarkdownEditor"]');
  const input = scope?.querySelector('input[type="file"]');

  box.focus();

  if (!input) {
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));

    return;
  }

  input.files = transfer.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

// True once the visible composer's text differs from `before`: GitHub started the upload (a placeholder or the link).
async function changed(before, deadline) {
  if ((visibleComposer()?.value ?? before) !== before) return true;

  if (Date.now() > deadline) return false;

  await pause(250);

  return changed(before, deadline);
}

// A freshly loaded editor shows its textarea before it handles a paste, and a paste in that gap is dropped silently:
// hand the file again until the upload starts. Each wait is long enough that a slow start is not handed twice.
async function handUntilUploading(transfer, before, attempts = 4) {
  hand(await commentBox(), transfer);

  if (await changed(before, Date.now() + HAND_WAIT_MS)) return;

  if (attempts <= 1) {
    throw new Error('The comment box never started an upload: is the page fully loaded and logged in?');
  }

  await handUntilUploading(transfer, before, attempts - 1);
}

// The link lands in whichever composer is visible: a React editor may re-render the textarea mid-upload.
async function waitForLink(deadline) {
  const match = visibleComposer()?.value.match(ATTACHMENT);

  if (match) return match[0];

  if (Date.now() > deadline) {
    throw new Error('GitHub inserted no attachment link in time: is the file under 10 MB?');
  }

  await pause(500);

  return waitForLink(deadline);
}

// Put the box back as it was. The native value setter plus an input event keeps a React-driven editor's state in
// step (assigning `value` directly would be overwritten on its next render).
function restore(text) {
  const box = visibleComposer();

  if (!box) return;

  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, text);
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

globalThis.attachVideo = async (rawUrl, name = rawUrl.split('/').pop()) => {
  const before = (await commentBox()).value;

  await handUntilUploading(await fetchVideo(rawUrl, name), before);
  const link = await waitForLink(Date.now() + TIMEOUT_MS);

  restore(before);

  return link;
};

globalThis.startAttachVideo = (rawUrl, name) => {
  globalThis.__attachVideoResult = 'pending';
  globalThis
    .attachVideo(rawUrl, name)
    .then((link) => {
      globalThis.__attachVideoResult = link;
    })
    .catch((error) => {
      globalThis.__attachVideoResult = `error: ${error.message}`;
    });

  return 'started';
};

globalThis.attachVideoResult = () => globalThis.__attachVideoResult ?? 'not started';
