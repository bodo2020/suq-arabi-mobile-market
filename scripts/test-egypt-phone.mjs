import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import ts from 'typescript';

const read = (relativePath) => fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8');
function transpile(path, requireStub = undefined) {
  const javascript = ts.transpileModule(read(path), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = { exports: {}, require: requireStub };
  vm.runInNewContext(javascript, context, { filename: path });
  return context.exports;
}
const authUi = transpile('../src/utils/authUi.ts');
const egypt = transpile('../src/utils/egyptPhone.ts', (name) => {
  assert.equal(name, '@/utils/authUi');
  return authUi;
});

for (const [input, expected] of [
  ['01012345678', '+201012345678'],
  ['1012345678', '+201012345678'],
  ['+201012345678', '+201012345678'],
  ['201012345678', '+201012345678'],
  ['00201012345678', '+201012345678'],
  ['٠١٠١٢٣٤٥٦٧٨', '+201012345678'],
  ['۰۱۰۱۲۳۴۵۶۷۸', '+201012345678'],
  ['01112345678', '+201112345678'],
  ['01212345678', '+201212345678'],
  ['01512345678', '+201512345678'],
]) {
  assert.equal(egypt.isValidEgyptianMobile(input), true, input);
  assert.equal(egypt.egyptianMobileE164(input), expected, input);
}
for (const input of ['', '01012', '01412345678', '+966501234567', '+971501234567', '010123456789']) {
  assert.equal(egypt.isValidEgyptianMobile(input), false, input);
}

// Shared vectors (same file in the POS repo market-maadaoui-sells; SQL normalize_eg_mobile_v1 must agree).
// The vectors' e164 is the wa.me form (no plus); the app keeps the plus for Supabase phone auth.
const vectors = JSON.parse(read('../contracts/egypt-phone.vectors.json'));
assert.ok(Array.isArray(vectors.cases) && vectors.cases.length > 0, 'egypt-phone vectors present');
for (const { input, e164, local } of vectors.cases) {
  const value = input ?? '';
  const valid = egypt.isValidEgyptianMobile(value);
  assert.equal(valid, e164 !== null, `vector ${JSON.stringify(input)}: valid`);
  if (!valid) continue;
  assert.equal(egypt.egyptianMobileE164(value), `+${e164}`, `vector ${JSON.stringify(input)}: e164`);
  assert.equal(`0${egypt.egyptianMobileDigits(value)}`, local, `vector ${JSON.stringify(input)}: local`);
}

// The first typed digit should be checked immediately without waiting for submit.
for (const entered of ['2', '3', '4', '9', '٥', '٧', ' ٨', '+966501234567']) {
  assert.match(egypt.egyptianPhoneStartError(entered), /0 أو 1/, entered);
}
for (const entered of ['', '0', '01', '1', '10', '٠', '١', '01012345678',
  '+2', '+20', '+201012345678', '00201012345678', '201012345678']) {
  assert.equal(egypt.egyptianPhoneStartError(entered), '', entered);
}

const field = read('../src/components/auth/EgyptPhoneField.tsx');
assert.match(field, /dir="ltr"\s+className=\{cn\(/);
assert.match(field, /role="alert"/);
assert.match(field, /aria-describedby=\{startError/);
assert.match(field, /egyptianPhoneStartError\(currentValue\)/);
assert.ok(field.indexOf('+20') < field.indexOf('<Input'), 'Egypt prefix renders on the visual left in an LTR flex row');
assert.match(field, /px-3 text-left text-base/);
const layout = read('../src/components/layout/AuthLayout.tsx');
assert.match(layout, /<BrandMark variant="mark"/);
assert.match(layout, /<BrandWordmark className="brand-name--home auth-welcome-wordmark" \/>/);
assert.match(layout, /variant\?: 'welcome' \| 'flow'/);
assert.match(layout, /يا أهلاً بيك في/);
assert.doesNotMatch(layout, /تصفح كضيف|حسابك في سوبر ماركو|auth-eyebrow|auth-guest|auth-footer/);
const login = read('../src/pages/PhoneLogin.tsx');
assert.match(login, /<AuthLayout variant=\{step === 'phone' \? 'welcome' : 'flow'\}/);
assert.match(login, /<AuthHeading title="كمّل دخولك" \/>/);
assert.match(login, /'يلا نكمل'/);
assert.doesNotMatch(login, /<AuthHeading title="تسجيل الدخول"/);
assert.doesNotMatch(login, /autoFocus\s+aria-invalid/);
assert.doesNotMatch(login, /أهلًا بيك في سوبر ماركو|لو الرقم جديد هنبعت OTP|نسيت الباسورد\? هنأكد رقمك/);
// OTP and password creation use the same bag-first flow without repeating the welcome.
const otp = read('../src/pages/PhoneVerify.tsx');
assert.match(otp, /<AuthHeading title=\{step === 'phone'/);
assert.match(otp, /اكتب كود التحقق/);
assert.match(otp, /className="auth-recipient"/);
assert.match(otp, /className="auth-otp-group"/);
assert.match(otp, /'auth-otp-slot( is-filled)?'/);
assert.match(otp, /إعادة إرسال الكود/);
assert.match(otp, /onClick=\{\(\) => void verify\(\)\}/);
assert.match(otp, /onClick=\{\(\) => void sendOtp\(true\)\}/);
assert.doesNotMatch(otp, /<BrandWordmark|يا أهلاً بيك في/);
const register = read('../src/pages/Register.tsx');
assert.match(register, /فاضل خطوة ونخلص/);
assert.match(register, /auth-verified-number/);
assert.match(register, /<PasswordRules password=\{password\} confirmPassword=\{confirmPassword\}/);
assert.match(register, /completeProfile/);
assert.match(register, /auth-field-input/);
const reset = read('../src/pages/UpdatePassword.tsx');
assert.match(reset, /اختار كلمة مرور جديدة/);
assert.match(reset, /recoveryProofMatches/);
assert.match(reset, /auth-card auth-card--flow/);
assert.match(reset, /<PasswordRules password=\{password\} confirmPassword=\{confirmPassword\}/);
const passwordRules = read('../src/components/auth/PasswordRules.tsx');
assert.match(passwordRules, /auth-password-rules/);
assert.doesNotMatch(passwordRules, /rounded-2xl bg-/);
const heading = read('../src/components/auth/AuthHeading.tsx');
assert.doesNotMatch(heading, /auth-feature-icon|<Icon/);
assert.doesNotMatch(layout, /<HeaderBrand|auth-brand-symbol|auth-guest/);
const css = read('../src/components/layout/auth.css');
assert.match(css, /#e6f9ee/);
assert.match(css, /#edf9f1/);
assert.match(css, /#f4fbf6/);
assert.match(css, /\.auth-brand--welcome/);
assert.match(css, /\.auth-card--entry/);
assert.match(css, /\.auth-primary-button/);
assert.match(css, /\.auth-otp-group/);
assert.match(css, /\.auth-otp-slot/);
assert.match(css, /\.auth-verified-number/);
assert.match(css, /\.auth-password-rules/);
assert.match(css, /max-width: 350px/);
assert.doesNotMatch(css, /\.auth-brand-symbol/);
assert.doesNotMatch(field, /DropdownMenu|ChevronDown/);

for (const path of ['PhoneLogin', 'PhoneVerify', 'ForgotPassword', 'ChangePhone']) {
  const page = read(`../src/pages/${path}.tsx`);
  assert.match(page, /<EgyptPhoneField/);
  assert.doesNotMatch(page, /<CountryCodeSelector/);
}
const context = read('../src/contexts/UserContext.tsx');
assert.match(context, /isValidEgyptianMobile\(normalizedPhone\)/);
const edge = read('../supabase/functions/customer-auth-route/index.ts');
assert.match(edge, /egypt_phone_only/);
console.log('PASS: Egyptian phone, bag-first welcome, OTP six-cell flow, password creation/reset and responsive auth styles.');
