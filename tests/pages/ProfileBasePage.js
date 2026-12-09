import { expect } from '@playwright/test';

/**
 * Base page object for KARMASRI Officer Profile category sections.
 * Centralizes authentication, profile navigation, accordion handling,
 * modal dropdown selection, save/validation checks, tile counting, and sign-out.
 */
export class ProfileBasePage {
  /**
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    this.baseUrl = process.env.BASE_URL || 'https://qaaas.cdipd.in';
  }

  /**
   * Signs into the KARMASRI portal and navigates to `/er-profile/`.
   * @param {string} [email]
   * @param {string} [password]
   */
  async loginAndNavigateToProfile(
    email = process.env.LOGIN_EMAIL || 'midhun.sb+104@duk.ac.in',
    password = process.env.LOGIN_PASSWORD || 'Test@123'
  ) {
    await this.page.goto(`${this.baseUrl}/login/`, { waitUntil: 'networkidle' });

    const emailInput = this.page.getByRole('textbox', { name: 'Email address' });
    await emailInput.click();
    await emailInput.fill(email);

    const passwordInput = this.page.getByRole('textbox', { name: 'Password' });
    await passwordInput.click();
    await passwordInput.fill(password);

    // Wait briefly for reCAPTCHA initialization before submitting
    await this.page.waitForTimeout(2000);
    const signInBtn = this.page.getByRole('button', { name: 'Sign in' });
    await signInBtn.click();

    // Retry once if reCAPTCHA validation hiccup ("Something went wrong") occurs
    try {
      await this.page.waitForURL((url) => !url.pathname.includes('/login/'), { timeout: 12000 });
    } catch (_) {
      const errorBanner = this.page.getByText(/Something went wrong/i);
      if (await errorBanner.isVisible().catch(() => false)) {
        await this.page.waitForTimeout(2000);
        await signInBtn.click();
      }
      await this.page.waitForURL((url) => !url.pathname.includes('/login/'), { timeout: 25000 });
    }

    if (!this.page.url().includes('/er-profile/')) {
      const profileLinkOrBtn = this.page.getByRole('link', { name: /Your Profile/i })
        .or(this.page.getByRole('button', { name: /(View|Your) Profile/i }))
        .or(this.page.locator('a[href*="er-profile"]'));

      try {
        await profileLinkOrBtn.first().click({ timeout: 8000 });
        await this.page.waitForURL(/.*er-profile.*/, { timeout: 10000 });
      } catch (_) {
        await this.page.goto(`${this.baseUrl}/er-profile/`, { waitUntil: 'domcontentloaded' });
      }
    }

    await this.page.waitForLoadState('domcontentloaded');
  }

  /**
   * Expands a profile accordion section if collapsed.
   * @param {string} sectionSelector
   * @param {RegExp} sectionTitleRegex
   * @returns {Promise<import('@playwright/test').Locator>}
   */
  async expandSection(sectionSelector, sectionTitleRegex) {
    const section = this.page.locator(sectionSelector);
    await section.waitFor({ state: 'visible', timeout: 45000 });

    const headerBtn = section.getByRole('button', { name: sectionTitleRegex }).first();
    await headerBtn.scrollIntoViewIfNeeded();
    if ((await headerBtn.getAttribute('aria-expanded')) !== 'true') {
      await headerBtn.click();
      await this.page.waitForTimeout(300);
    }
    return section;
  }

  /**
   * Returns the current tile count shown in the right-hand Sections sidebar summary
   * (or counts rendered cards if sidebar summary is unavailable).
   * @param {RegExp} sectionTitleRegex
   * @param {string} sectionSelector
   * @returns {Promise<number>}
   */
  async getSectionTileCount(sectionTitleRegex, sectionSelector) {
    const sidebarBtn = this.page.getByRole('button', { name: sectionTitleRegex }).last();
    const sidebarText = (await sidebarBtn.innerText().catch(() => '')) || '';
    const countMatch = /(\d+)\s*\/\s*\d+/.exec(sidebarText);
    if (countMatch) {
      return Number(countMatch[1]);
    }
    if (/None/i.test(sidebarText)) {
      return 0;
    }
    // Fallback: count cards inside section
    const section = this.page.locator(sectionSelector);
    return section.locator('div.rounded-xl, div.rounded-2xl').count();
  }

  /**
   * Polls the section tile count until it reaches expectedCount (handles async post-save profile refresh).
   * @param {RegExp} sectionTitleRegex
   * @param {string} sectionSelector
   * @param {number} expectedCount
   * @returns {Promise<number>}
   */
  async waitForSectionTileCount(sectionTitleRegex, sectionSelector, expectedCount) {
    try {
      await expect.poll(
        () => this.getSectionTileCount(sectionTitleRegex, sectionSelector),
        { timeout: 8000 }
      ).toBe(expectedCount);
    } catch (_) {
      // Fallback: reload profile if the UI skipped/delayed its background refresh after a 200 POST
      await this.page.reload({ waitUntil: 'domcontentloaded' });
      await this.expandSection(sectionSelector, sectionTitleRegex);
      await expect.poll(
        () => this.getSectionTileCount(sectionTitleRegex, sectionSelector),
        { timeout: 15000 }
      ).toBe(expectedCount);
    }
    return expectedCount;
  }

  /**
   * Expands a profile accordion section and opens its Add modal.
   * @param {string} sectionSelector - e.g. '#section-3'
   * @param {RegExp} sectionTitleRegex - e.g. /Deputation Details/i
   * @param {RegExp} addButtonRegex - e.g. /Add Deputation/i
   * @returns {Promise<import('@playwright/test').Locator>}
   */
  async openSectionAndClickAdd(sectionSelector, sectionTitleRegex, addButtonRegex) {
    const section = await this.expandSection(sectionSelector, sectionTitleRegex);

    const addBtn = section.getByRole('button', { name: addButtonRegex }).first();
    await addBtn.waitFor({ state: 'visible', timeout: 10000 });
    await addBtn.scrollIntoViewIfNeeded();
    await addBtn.click();

    const dialog = this.page.locator('[role="dialog"][data-open]').last();
    await dialog.getByRole('button', { name: 'Save', exact: true }).waitFor({ state: 'visible', timeout: 10000 });
    return dialog;
  }

  /**
   * Opens a custom dropdown inside an Add/Edit modal and chooses the desired option,
   * falling back to the first selectable item if the preferred label is unavailable.
   * @param {import('@playwright/test').Locator} dialog
   * @param {import('@playwright/test').Locator} trigger
   * @param {string} preferredOption
   */
  async selectModalDropdown(dialog, trigger, preferredOption) {
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await this.page.waitForTimeout(300);

    const triggerId = await trigger.getAttribute('id');
    const candidates = dialog
      .getByRole('button', { name: preferredOption, exact: false })
      .or(this.page.getByRole('button', { name: preferredOption, exact: false }))
      .or(this.page.getByRole('option', { name: preferredOption, exact: false }));

    const count = await candidates.count();
    for (let i = 0; i < count; i++) {
      const option = candidates.nth(i);
      const optId = await option.getAttribute('id');
      if ((!triggerId || optId !== triggerId) && (await option.isVisible())) {
        await option.click();
        await this.page.waitForTimeout(250);
        return;
      }
    }

    // Fallback to first selectable option in dropdown list
    const fallbackOptions = dialog.locator('ul li button, ul button, [role="listbox"] [role="option"]');
    const fallbackCount = await fallbackOptions.count();
    for (let i = 0; i < fallbackCount; i++) {
      const option = fallbackOptions.nth(i);
      const text = (await option.innerText() || '').trim();
      if (text && !/^select\b/i.test(text) && (await option.isVisible())) {
        await option.click();
        await this.page.waitForTimeout(250);
        return;
      }
    }

    throw new Error(`Could not select dropdown option "${preferredOption}"`);
  }

  /**
   * Clicks Save inside the modal and waits until the modal submits and closes.
   * @param {import('@playwright/test').Locator} dialog
   */
  async saveAndVerifyClosed(dialog) {
    const saveBtn = dialog.getByRole('button', { name: 'Save', exact: true });
    const responses = [];
    const onResp = (res) => {
      if (res.request().method() !== 'GET') {
        responses.push(`${res.status()} ${res.url()}`);
      }
    };
    this.page.on('response', onResp);

    try {
      // Blur any active date/file input before submitting
      await dialog.locator('h3').first().click().catch(() => { });
      await this.page.waitForTimeout(400);
      await saveBtn.click();

      try {
        await expect(saveBtn).toBeHidden({ timeout: 8000 });
      } catch (_) {
        const inlineErrCount = await dialog.locator('[class*="text-red"], [role="alert"]').count().catch(() => 0);
        if (responses.length === 0 && inlineErrCount === 0 && (await saveBtn.isVisible().catch(() => false))) {
          await this.page.waitForTimeout(400);
          await saveBtn.click();
        }
        await expect(saveBtn).toBeHidden({ timeout: 20000 });
      }
    } catch (err) {
      const toasts = await this.page.locator('[role="alert"], .Toastify__toast').allInnerTexts().catch(() => []);
      console.log('  [saveAndVerifyClosed DEBUG] responses:', responses, 'toasts:', toasts);
      throw err;
    } finally {
      this.page.off('response', onResp);
    }
    await this.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => { });
    await this.page.waitForTimeout(500);
  }

  /**
   * Submits an invalid/incomplete modal and verifies it stays open and displays validation errors
   * or an error toast.
   * @param {import('@playwright/test').Locator} dialog
   * @param {RegExp[]} expectedPatterns
   * @returns {Promise<{ inlineErrors: string[], toastErrors: string[] }>}
   */
  async submitExpectingFailure(dialog, expectedPatterns = []) {
    const saveBtn = dialog.getByRole('button', { name: 'Save', exact: true });
    await this.page.waitForTimeout(300);
    await saveBtn.click();
    await this.page.waitForTimeout(1000);

    // Modal should remain open on negative test cases
    await expect(saveBtn).toBeVisible({ timeout: 5000 });

    const inlineErrors = (await dialog.locator('[class*="text-red"], [role="alert"]').allInnerTexts())
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter((s) => s && s !== '*');

    const toastErrors = (await this.page.locator('[role="alert"], .Toastify__toast').allInnerTexts())
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    const combinedText = [...inlineErrors, ...toastErrors].join(' | ');
    for (const pattern of expectedPatterns) {
      expect(combinedText).toMatch(pattern);
    }

    return { inlineErrors, toastErrors };
  }

  /**
   * Clicks Save and detects whether the submission succeeded (modal closed)
   * or was rejected (modal remained open with error/toast).
   * @param {import('@playwright/test').Locator} dialog
   */
  async submitAndInspectOutcome(dialog) {
    const saveBtn = dialog.getByRole('button', { name: 'Save', exact: true });
    const capturedResponses = [];
    const preExistingToasts = new Set(
      (await this.page.locator('[role="alert"], .Toastify__toast').allInnerTexts().catch(() => []))
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
    );
    const observedToasts = new Set();
    const onResponse = async (res) => {
      if (res.request().method() !== 'GET') {
        capturedResponses.push({
          status: res.status(),
          url: res.url(),
        });
      }
    };
    this.page.on('response', onResponse);

    // Blur any active date/file input before submitting
    await dialog.locator('h3').first().click().catch(() => { });
    await this.page.waitForTimeout(500);
    await saveBtn.click();

    const anySaveBtn = this.page.locator('[role="dialog"] button[type="submit"]');
    let closed = false;
    let consecutiveHidden = 0;
    let retriedClick = false;
    const startTime = Date.now();
    const deadline = startTime + 10000;
    try {
      while (Date.now() < deadline) {
        const currentToasts = await this.page.locator('[role="alert"], .Toastify__toast').allInnerTexts().catch(() => []);
        for (const t of currentToasts) {
          const clean = t.replace(/\s+/g, ' ').trim();
          if (clean && !preExistingToasts.has(clean)) observedToasts.add(clean);
        }
        const stillVisible = await anySaveBtn.last().isVisible().catch(() => false);
        if (!stillVisible) {
          consecutiveHidden++;
          if (consecutiveHidden >= 2) {
            closed = true;
            break;
          }
        } else {
          consecutiveHidden = 0;
          if (!retriedClick && Date.now() - startTime > 3500 && capturedResponses.length === 0 && observedToasts.size === 0) {
            retriedClick = true;
            await saveBtn.click().catch(() => { });
          }
        }
        await this.page.waitForTimeout(300);
      }
    } finally {
      this.page.off('response', onResponse);
    }

    const activeDialog = this.page.locator('[role="dialog"]').last();
    const inlineErrors = closed
      ? []
      : (await activeDialog.locator('[class*="text-red"], [role="alert"]').allInnerTexts().catch(() => []))
        .map((s) => s.replace(/\s+/g, ' ').trim())
        .filter((s) => s && s !== '*');

    if (!closed) {
      await this.closeModal(activeDialog);
    }

    return {
      closed,
      capturedResponses,
      inlineErrors,
      toastMessages: Array.from(observedToasts),
    };
  }

  /**
   * Closes an open modal via Cancel.
   * @param {import('@playwright/test').Locator} dialog
   */
  async closeModal(dialog) {
    const cancelBtn = this.page.locator('[role="dialog"]').last().getByRole('button', { name: /Cancel|Close/i }).first();
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
      await this.page.waitForTimeout(400);
    }
  }

  /**
   * Signs out from the portal and verifies redirect to the login page.
   */
  async signOut() {
    const userMenuBtn = this.page.locator('button[id^="headlessui-menu-button-"]').first();
    if (await userMenuBtn.isVisible().catch(() => false)) {
      await userMenuBtn.click();
      const signOutMenuItem = this.page.getByRole('menuitem', { name: /Sign out/i }).first();
      await signOutMenuItem.waitFor({ state: 'visible', timeout: 5000 });
      await signOutMenuItem.click();
    } else {
      const sidebarSignOut = this.page.getByRole('button', { name: /Sign out/i }).first();
      if (await sidebarSignOut.isVisible().catch(() => false)) {
        await sidebarSignOut.click();
      }
    }
    await expect(this.page).toHaveURL(/.*login.*/, { timeout: 15000 });
  }
}
