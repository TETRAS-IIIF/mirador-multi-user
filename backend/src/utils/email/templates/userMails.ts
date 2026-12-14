import { escapeHtml } from '../../escape-html';
import { Language } from '../utils';

/** A mail ready to send: the instance prefix is added to the subject later. */
export type UserMail = { subject: string; html: string; text: string };

/** Why the address is being confirmed. */
export type ConfirmationPurpose = 'signUp' | 'emailChange';

type Paragraphs = {
  subject: string;
  title: string;
  greeting: string;
  intro: string;
  action: string;
  expiry: string;
  fallback: string;
  ignore: string;
  thanks: string;
  team: string;
};

const instance = () => process.env.INSTANCE_NAME ?? '';

function texts(
  kind: ConfirmationPurpose | 'resetPassword',
  language: string,
  name: string,
  minutes: number,
): Paragraphs {
  const site = instance();
  if (language === Language.FRENCH) {
    const common = {
      greeting: `Bonjour ${name},`,
      expiry: `Ce lien expire dans ${minutes} minutes.`,
      fallback:
        "Si le lien ne fonctionne pas, copiez-collez l'adresse dans la barre d'adresse de votre navigateur.",
      thanks: 'Merci,',
      team: `L'équipe ${site}`,
    };
    switch (kind) {
      case 'signUp':
        return {
          ...common,
          subject: 'Confirmez votre compte',
          title: 'Confirmez votre adresse e-mail',
          intro: `Bienvenue sur ${site} ! Votre compte a été créé.`,
          action:
            "Pour confirmer votre adresse e-mail et accepter les conditions d'utilisation, cliquez sur le lien ci-dessous :",
          ignore:
            "Si vous n'avez pas créé de compte, ignorez cet e-mail : aucun compte ne sera activé.",
        };
      case 'emailChange':
        return {
          ...common,
          subject: 'Confirmez votre nouvelle adresse e-mail',
          title: 'Confirmez votre nouvelle adresse e-mail',
          intro: `L'adresse e-mail de votre compte ${site} a été changée pour celle-ci.`,
          action:
            'Pour confirmer cette nouvelle adresse, cliquez sur le lien ci-dessous :',
          ignore:
            "Si vous n'avez pas demandé ce changement, ignorez cet e-mail.",
        };
      case 'resetPassword':
        return {
          ...common,
          subject: 'Réinitialisation de votre mot de passe',
          title: 'Réinitialisation de votre mot de passe',
          intro: `Une réinitialisation du mot de passe de votre compte ${site} a été demandée.`,
          action:
            'Pour choisir un nouveau mot de passe, cliquez sur le lien ci-dessous :',
          ignore:
            "Si vous n'avez pas fait cette demande, ignorez cet e-mail : votre mot de passe ne change pas.",
        };
    }
  }
  const common = {
    greeting: `Hello ${name},`,
    expiry: `This link expires in ${minutes} minutes.`,
    fallback:
      "If the link doesn't work, copy and paste it into your browser's address bar.",
    thanks: 'Thanks,',
    team: `The ${site} team`,
  };
  switch (kind) {
    case 'signUp':
      return {
        ...common,
        subject: 'Confirm your account',
        title: 'Confirm your email address',
        intro: `Welcome to ${site}! Your account has been created.`,
        action:
          'To confirm your email address and accept the terms of use, click the link below:',
        ignore:
          "If you didn't create an account, ignore this email: no account will be activated.",
      };
    case 'emailChange':
      return {
        ...common,
        subject: 'Confirm your new email address',
        title: 'Confirm your new email address',
        intro: `The email address of your ${site} account was changed to this one.`,
        action: 'To confirm this new address, click the link below:',
        ignore: "If you didn't ask for this change, ignore this email.",
      };
    case 'resetPassword':
      return {
        ...common,
        subject: 'Reset your password',
        title: 'Reset your password',
        intro: `A password reset was requested for your ${site} account.`,
        action: 'To choose a new password, click the link below:',
        ignore:
          "If you didn't ask for it, ignore this email: your password stays the same.",
      };
  }
}

function render(
  kind: ConfirmationPurpose | 'resetPassword',
  data: { url: string; name: string; language: string; minutes: number },
): UserMail {
  const language =
    data.language === Language.FRENCH ? Language.FRENCH : Language.ENGLISH;
  // The HTML gets escaped values; the plain text, the raw ones.
  const h = texts(kind, language, escapeHtml(data.name), data.minutes);
  const t = texts(kind, language, data.name, data.minutes);
  const url = escapeHtml(data.url);
  const html = `<!DOCTYPE html>
<html lang="${language}">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(h.title)}</title>
  </head>
  <body style="font-family: Arial, sans-serif; line-height: 1.6;">
    <div style="max-width: 600px; margin: auto;">
      <p>${h.greeting}</p>
      <p>${escapeHtml(h.intro)}</p>
      <p>${escapeHtml(h.action)}</p>
      <p><a href="${url}" style="color: #1a73e8;">${url}</a></p>
      <p>${escapeHtml(h.expiry)} ${escapeHtml(h.fallback)}</p>
      <p>${escapeHtml(h.ignore)}</p>
      <p>${escapeHtml(h.thanks)}<br/>${escapeHtml(h.team)}</p>
    </div>
  </body>
</html>
`;
  const text = [
    t.greeting,
    '',
    t.intro,
    t.action,
    data.url,
    '',
    `${t.expiry} ${t.fallback}`,
    t.ignore,
    '',
    t.thanks,
    t.team,
    '',
  ].join('\n');
  return { subject: t.subject, html, text };
}

/** Mail asking to confirm an address: after sign-up, or after an email change. */
export function confirmationMail(data: {
  purpose: ConfirmationPurpose;
  url: string;
  name: string;
  language: string;
  minutes: number;
}): UserMail {
  return render(data.purpose, data);
}

/** Mail with the "reset your password" link. */
export function resetPasswordMail(data: {
  url: string;
  name: string;
  language: string;
  minutes: number;
}): UserMail {
  return render('resetPassword', data);
}
