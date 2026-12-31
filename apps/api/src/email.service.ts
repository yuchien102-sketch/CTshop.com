import { Injectable, ServiceUnavailableException } from '@nestjs/common';

@Injectable()
export class EmailService {
  private transporter: any = null;

  private getTransporter() {
    const host = process.env.SMTP_HOST || '';
    const port = Number(process.env.SMTP_PORT || 587);
    const user = process.env.SMTP_USER || '';
    const pass = process.env.SMTP_PASS || '';
    const from = process.env.MAIL_FROM || user;
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !from) {
      throw new ServiceUnavailableException('尚未完成郵件伺服器設定');
    }
    if (!this.transporter) {
      const nodemailer = require('nodemailer');
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        requireTLS: port === 587,
        auth: { user, pass },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
        tls: { minVersion: 'TLSv1.2' }
      });
    }
    return { transporter: this.transporter, from };
  }

  async sendTest(to: string) {
    const { transporter, from } = this.getTransporter();
    try {
      await transporter.verify();
      const result = await transporter.sendMail({
        from,
        to,
        subject: 'CT Shop｜商城郵件連線測試',
        text: '這是一封商城郵件系統測試信。若你收到此信，代表 SMTP 寄信設定已成功。',
        html: '<div style="font-family:Arial,sans-serif;line-height:1.7"><h2>CT Shop 郵件連線測試</h2><p>若你收到此信，代表商城 SMTP 寄信設定已成功。</p><p style="color:#64748b">此為系統測試郵件，無需回覆。</p></div>'
      });
      return { accepted: Array.isArray(result.accepted) ? result.accepted.length : 0, messageId: result.messageId };
    } catch {
      this.transporter = null;
      throw new ServiceUnavailableException('郵件寄送失敗，請檢查 SMTP 主機、連接埠及應用程式密碼');
    }
  }
}
