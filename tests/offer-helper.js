// The offer screen has no typing boxes any more (the screenshot fills the fee and miles in). Tests that need a value set it on the
// hidden fields the screen keeps as its state, then fire the same input event a screenshot read would cause.
async function offerField(page, name, value) {
  await page.evaluate(({ name, value }) => {
    const input = document.querySelector(`#of [name=${name}]`);
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, { name, value });
}
module.exports = { offerField };
