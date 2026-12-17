import branding from '../../data/branding.json'

/**
 * The organization running the session, from data/branding.json ("Presented
 * by …" on the host screen). Empty keeps the host screen generic.
 */
export const ORG_NAME: string = typeof branding.orgName === 'string' ? branding.orgName.trim().slice(0, 60) : ''
