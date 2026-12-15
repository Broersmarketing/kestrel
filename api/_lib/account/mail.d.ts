/** See mail.js. Only what the app's tests use is declared. */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
export function memoryMailer(options?: { onSend?: (message: MailMessage) => void }): Mailer & { sent: MailMessage[] };
