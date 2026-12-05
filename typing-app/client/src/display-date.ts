const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const timestamp = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

export const shortDate = (iso: string) => day.format(new Date(iso));
export const sessionDate = (iso: string) => timestamp.format(new Date(iso));
