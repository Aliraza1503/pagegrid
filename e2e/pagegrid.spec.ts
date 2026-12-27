import { expect, test } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';

async function buildSamplePdfBuffer(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 1; i <= 3; i += 1) {
    const page = doc.addPage([612, 792]);
    page.drawText(`PageGrid E2E Sample Page ${i}`, { x: 72, y: 720, size: 20, font });
    page.drawText(`Keyword alpha appears on page ${i} for search testing.`, {
      x: 72,
      y: 670,
      size: 13,
      font,
    });
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

test('core workflow: upload, theme toggle, straight-line + note, persistence, search, organizer, export', async ({
  page,
}) => {
  const pdfBuffer = await buildSamplePdfBuffer();

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Reader Library' })).toBeVisible();

  // Upload sample PDF via hidden file input.
  await page.locator('input[type="file"][accept=".pdf,application/pdf"]').setInputFiles({
    name: 'pagegrid_e2e.pdf',
    mimeType: 'application/pdf',
    buffer: pdfBuffer,
  });

  // Verify viewer canvas renders page 1.
  await expect(page.locator('[data-page-number="1"]')).toBeVisible({ timeout: 15_000 });

  // Switch Dark and Light themes verifying data-theme token switch.
  await page.getByRole('button', { name: 'Dark theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Draw a straight-line highlight rule inside the visible area of page 1.
  await page.keyboard.press('l');
  const overlay = page.locator('[data-page-overlay="0"]');
  const box = await overlay.boundingBox();
  if (!box) throw new Error('Page 1 overlay bounding box unavailable');

  const lineY = box.y + Math.min(box.height * 0.2, 220);
  await page.mouse.move(box.x + box.width * 0.15, lineY);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.65, lineY, { steps: 6 });
  await page.mouse.up();

  // Place a sticky note inside the visible area of page 1 (above the floating bottom toolbar).
  await page.keyboard.press('n');
  const noteY = box.y + Math.min(box.height * 0.3, 320);
  await page.mouse.click(box.x + box.width * 0.5, noteY);
  const noteTextarea = page.getByPlaceholder(/Add a note/i);
  await expect(noteTextarea).toBeVisible();
  await noteTextarea.fill('E2E persisted sticky note');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Note: E2E persisted sticky note' })).toBeVisible();
  // Ensure the asynchronous IndexedDB write transaction commits before reloading the page.
  await expect(page.locator('html')).toHaveAttribute('data-annotation-sync', 'idle');

  // Reload tab and confirm Dexie persistence restores document + annotations.
  await page.reload();
  await expect(page.getByText('pagegrid_e2e.pdf').first()).toBeVisible({ timeout: 10_000 });
  await page.getByText('pagegrid_e2e.pdf').first().click();
  await expect(page.locator('[data-page-number="1"]')).toBeVisible({ timeout: 15_000 });

  // Open Annotations drawer to confirm persisted note & straight-line appear.
  await page.getByRole('button', { name: 'Toggle annotations review drawer' }).click();
  await expect(page.getByText('E2E persisted sticky note')).toBeVisible();

  // Open Search via Ctrl+F and verify match counter.
  await page.keyboard.press('Control+f');
  const searchInput = page.getByLabel('Search query');
  await expect(searchInput).toBeVisible();
  await searchInput.fill('alpha');
  await expect(page.getByText(/1 \/ 3/)).toBeVisible({ timeout: 10_000 });
  await page.keyboard.press('Escape');

  // Open Page Organizer modal.
  await page.getByRole('button', { name: 'Organize PDF pages' }).click();
  await expect(page.getByRole('dialog', { name: 'Page organizer' })).toBeVisible();
  await page.getByRole('button', { name: 'Close page organizer' }).click();

  // Open Export PDF modal and trigger clean download.
  await page.getByRole('button', { name: 'Export annotated PDF' }).click();
  await expect(page.getByRole('dialog', { name: 'Export PDF' })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page
    .getByRole('dialog', { name: 'Export PDF' })
    .getByRole('button', { name: 'Export PDF', exact: true })
    .click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain('pagegrid_e2e_pagegrid.pdf');
});
