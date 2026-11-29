// The offer screen no longer shows fee/miles boxes (the screenshot fills them in); typing them is only offered when a
// screenshot can't be read. Tests that need to set a value directly reveal that fallback first, like a failed read would.
async function offerField(page, name, value) {
  await page.evaluate(() => { const m = document.querySelector('#manual-entry'); if (m) { m.hidden = false; m.open = true; } });
  await page.fill(`#of [name=${name}]`, value);
}
module.exports = { offerField };
