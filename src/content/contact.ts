/** The public profiles. The phone and the email are not here, nor anywhere in the repo: see private-contact.ts. */
export const contact = {
  linkedin: 'https://www.linkedin.com/in/jes%C3%BAs-jos%C3%A9-garc%C3%ADa-ayala-716294331/',
  github: 'https://github.com/Jergasus',
  instagram: 'https://www.instagram.com/_.jergasus._/',
  instagramHandle: '_.jergasus._',
} as const;

/** What a contact link ends with, after its address. */
export const whatsappRest = (message: string) => `?text=${encodeURIComponent(message)}`;
export const mailtoRest = (subject: string, body: string) => `?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
