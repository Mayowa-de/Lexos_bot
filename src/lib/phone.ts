/** Turns a phone number into the WhatsApp id Baileys uses for a direct chat. */
export function toUserJid(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return `${digits}@s.whatsapp.net`
}

export function jidUser(jid: string | null | undefined): string {
  if (!jid) return ''
  return jid.split('@')[0]?.split(':')[0] ?? ''
}
