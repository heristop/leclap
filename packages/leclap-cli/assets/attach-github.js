// Upload a committed evidence video as a GitHub attachment and return its `user-attachments` URL, the only kind of
// video link GitHub plays inline. Run it in the PR's own page, in the user's logged-in browser, through the agent's
// browser tool (Claude in Chrome's JavaScript tool, or the equivalent in Codex). There is no API for these uploads:
// it has to be the user's session.
//
// The page fetches the .mp4 from its pinned raw.githubusercontent.com URL (public, CORS-open), so the browser tool
// needs no access to local files. It hands the file to the PR's comment box, waits for GitHub to insert the
// attachment link, reads it, then takes back out only what GitHub inserted: nothing is posted, and anything typed in
// the box stays. The caller then writes the URL into the description with `gh pr edit`.
//
// Works on both PR pages:
// - the classic one: the comment form has its own file input, fed the way a drag-and-drop does;
// - the new one (the "Preview" PR experience): the composer renders only once scrolled into view, has a generated
//   id and no file input, but uploads a pasted file. So the script scrolls until the "Leave a comment" box shows up,
//   then pastes. Only that box is used: an open description editor or reply box is never touched.
//
// Usage: paste this file (pasting it again is harmless), then either
//   await attachVideo('https://raw.githubusercontent.com/heristop/leclap/<full-sha>/.github/pr-media/<slug>/evidence.mp4')
// or, when the browser tool times out a single call before the upload ends (around 45 s), start it and poll:
//   startAttachVideo('<raw-url>')   // returns 'started', or 'busy' while a run is pending
//   attachVideoResult()             // 'pending', the URL, or 'error: …' (stop polling on either)
//
// A private repo's raw URLs 404 in the page, and GitHub's CSP blocks blob: and localhost, so hand the file over
// through the page instead:
//   attachFileInput()               // adds <input type="file" id="leclap-attach-file">, returns '#leclap-attach-file'
//   (fill that input with the browser tool's file upload)
//   startAttachFile(name?)          // uploads input.files[0]; poll attachVideoResult() as above

{
  const ATTACHMENT = /https:\/\/github\.com\/user-attachments\/assets\/[0-9a-f-]+/g;
  const TIMEOUT_MS = 150_000;
  const COMPOSER_WAIT_MS = 15_000;
  const HAND_WAIT_MS = 8_000;
  const LATE_LINK_MS = 3_000;
  const FILE_INPUT_ID = 'leclap-attach-file';

  function pause(ms) {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  function visible(field) {
    return field !== null && field.offsetParent !== null;
  }

  // The comment composer only: the classic form's field, or the new page's "Leave a comment" box.
  function findComposer() {
    const classic =
      document.querySelector('#new_comment_field') ?? document.querySelector('textarea[name="comment[body]"]');

    if (visible(classic)) return classic;

    return (
      [...document.querySelectorAll('textarea')].find(
        (field) => visible(field) && /comment/i.test(field.placeholder)
      ) ?? null
    );
  }

  // The new page renders its composer lazily, at the bottom of the timeline.
  async function waitForComposer(deadline = Date.now() + COMPOSER_WAIT_MS) {
    const box = findComposer();

    if (box) return box;

    if (Date.now() > deadline) throw new Error('No comment box on this page: open the PR conversation, logged in.');

    window.scrollTo(0, document.body.scrollHeight);
    await pause(500);

    return waitForComposer(deadline);
  }

  // The pinned box, or its replacement if a React editor swapped the element out mid-upload.
  async function current(box) {
    return box.isConnected ? box : waitForComposer();
  }

  function newLinks(text, before) {
    return [...text.matchAll(ATTACHMENT)].map((match) => match[0]).filter((link) => !before.includes(link));
  }

  function transferOf(blob, name) {
    const transfer = new DataTransfer();

    transfer.items.add(new File([blob], name, { type: 'video/mp4' }));

    return transfer;
  }

  async function fetchVideo(rawUrl, name) {
    const response = await fetch(rawUrl);

    if (!response.ok) throw new Error(`Fetching ${rawUrl} failed: ${response.status}. Is the commit pushed?`);

    return transferOf(await response.blob(), name);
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

  // True once the box's text differs from `before`: GitHub started the upload (a placeholder or the link).
  async function changed(box, before, deadline) {
    if ((await current(box)).value !== before) return true;

    if (Date.now() > deadline) return false;

    await pause(250);

    return changed(box, before, deadline);
  }

  // A freshly loaded editor shows its textarea before it handles a paste, and a paste in that gap is dropped silently:
  // hand the file again until the upload starts. Each wait is long enough that a slow start is not handed twice.
  async function handUntilUploading(box, transfer, before, attempts = 4) {
    hand(await current(box), transfer);

    if (await changed(box, before, Date.now() + HAND_WAIT_MS)) return;

    if (attempts <= 1) {
      throw new Error('The comment box never started an upload: is the page fully loaded and logged in?');
    }

    await handUntilUploading(box, transfer, before, attempts - 1);
  }

  // The first attachment link that was not in the box before the upload.
  async function waitForLink(box, before, deadline) {
    const [link] = newLinks((await current(box)).value, before);

    if (link) return link;

    if (Date.now() > deadline) throw new Error('GitHub inserted no attachment link in time: is the file under 10 MB?');

    await pause(500);

    return waitForLink(box, before, deadline);
  }

  // Take out only what the upload inserted (its markdown line, link or not), so text typed meanwhile stays. The native
  // value setter plus an input event keeps a React-driven editor's state in step.
  function takeBack(box, before) {
    const kept = box.value
      .split('\n')
      .filter((line) => !(/user-attachments\/assets|Uploading/.test(line) && !before.includes(line)))
      .join('\n');
    // GitHub pads the link with blank lines: when nothing was typed meanwhile, the box goes back exactly as it was.
    const tidy = kept.trim() === before.trim() ? before : kept;

    if (tidy === box.value) return;

    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, tidy);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }

  async function upload(getTransfer) {
    const transfer = await getTransfer();
    const box = await waitForComposer();
    const before = box.value;

    await handUntilUploading(box, transfer, before);
    const link = await waitForLink(box, before, Date.now() + TIMEOUT_MS);

    takeBack(await current(box), before);
    // A retried hand can finish after the first one: clear its late link too.
    await pause(LATE_LINK_MS);
    takeBack(await current(box), before);

    return link;
  }

  function track(run) {
    if (globalThis.__attachVideoResult === 'pending') return 'busy';

    globalThis.__attachVideoResult = 'pending';
    run()
      .then((link) => {
        globalThis.__attachVideoResult = link;
      })
      .catch((error) => {
        globalThis.__attachVideoResult = `error: ${error.message}`;
      });

    return 'started';
  }

  function fileInput() {
    return document.getElementById(FILE_INPUT_ID);
  }

  globalThis.attachVideo = (rawUrl, name = rawUrl.split('/').pop()) => upload(() => fetchVideo(rawUrl, name));

  globalThis.startAttachVideo = (rawUrl, name) => track(() => globalThis.attachVideo(rawUrl, name));

  globalThis.attachFileInput = () => {
    if (fileInput()) return `#${FILE_INPUT_ID}`;

    const input = document.createElement('input');

    input.type = 'file';
    input.id = FILE_INPUT_ID;
    input.style.display = 'none';
    document.body.appendChild(input);

    return `#${FILE_INPUT_ID}`;
  };

  globalThis.attachFile = (name) =>
    upload(async () => {
      const file = fileInput()?.files?.[0];

      if (!file) {
        throw new Error(`no file in #${FILE_INPUT_ID}: fill it with the browser tool's file upload first`);
      }

      return transferOf(file, name ?? file.name);
    });

  globalThis.startAttachFile = (name) => track(() => globalThis.attachFile(name));

  globalThis.attachVideoResult = () => globalThis.__attachVideoResult ?? 'not started';
}
