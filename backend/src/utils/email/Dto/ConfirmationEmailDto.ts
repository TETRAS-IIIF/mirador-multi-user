import { ConfirmationPurpose } from '../templates/userMails';

export class ConfirmationEmailDto {
  to: string;
  /** signUp: welcome and terms; emailChange: confirm the new address. */
  purpose: ConfirmationPurpose;
  userName: string;
  language: string;
}
