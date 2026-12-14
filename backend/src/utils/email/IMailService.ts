export interface MailService {
  /**
   * @description Send email
   */
  sendMail(content: NonNullable<unknown>): Promise<void>;
}
