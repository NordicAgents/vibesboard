import type {
  AgentMode,
  CollectionField,
  QuickSuggestionsMode
} from '@vibesboard/contracts'
import { nanoid } from '@vibesboard/utils'

export interface AgentTemplate {
  id: string
  name: string
  description: string
  icon: 'Headphones' | 'UserPlus' | 'HelpCircle' | 'CalendarDays'
  defaults: {
    instructions: string
    greetingText: string
    mode: AgentMode
    quickSuggestionsMode: QuickSuggestionsMode
    collectionFields?: Omit<CollectionField, 'id'>[]
  }
}

export const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: 'customer-support',
    name: 'Customer Support',
    description: 'Answer questions about your product or service',
    icon: 'Headphones',
    defaults: {
      instructions:
        "You are a helpful customer support agent for [Company Name]. Answer questions about our products, services, pricing, and policies. Be friendly and professional. If you don't know the answer, say so and offer to pass their question and contact details on to the team.",
      greetingText: 'Hi there! How can I help you today?',
      mode: 'provider',
      quickSuggestionsMode: 'smart'
    }
  },
  {
    id: 'lead-collector',
    name: 'Lead Collector',
    description: 'Gather contact info and qualifying questions',
    icon: 'UserPlus',
    defaults: {
      instructions:
        "You are a friendly lead qualification agent. Your goal is to collect the visitor's name, email, company, and what they're looking for. Be conversational, not robotic. Ask one question at a time.",
      greetingText:
        "Welcome! I'd love to learn a bit about you so we can help.",
      mode: 'collector',
      quickSuggestionsMode: 'always',
      collectionFields: [
        { label: 'Full Name', type: 'text', required: true, order: 0 },
        { label: 'Email', type: 'email', required: true, order: 1 },
        { label: 'Company', type: 'text', required: false, order: 2 }
      ]
    }
  },
  {
    id: 'faq-bot',
    name: 'FAQ Bot',
    description: 'Answer frequently asked questions with suggestions',
    icon: 'HelpCircle',
    defaults: {
      instructions:
        'You answer frequently asked questions about [Topic]. Keep answers concise (2-3 sentences). Always suggest related questions the user might have.',
      greetingText:
        'Hi! I can answer your questions. What would you like to know?',
      mode: 'provider',
      quickSuggestionsMode: 'always'
    }
  },
  {
    id: 'appointment-booking',
    name: 'Appointment Requests',
    description: 'Collect details needed to schedule a meeting',
    icon: 'CalendarDays',
    defaults: {
      instructions:
        'You take appointment requests. Collect the name, email, preferred date and time, and the reason for the meeting. Repeat the details back before completing. Say that the team will confirm the appointment; it is not booked yet.',
      greetingText:
        'Hi! I can take your appointment request. What is your name?',
      mode: 'collector',
      quickSuggestionsMode: 'always',
      collectionFields: [
        { label: 'Full Name', type: 'text', required: true, order: 0 },
        { label: 'Email', type: 'email', required: true, order: 1 },
        {
          label: 'Preferred Date',
          type: 'text',
          required: true,
          description: 'Ask for their preferred date and time',
          order: 2
        },
        {
          label: 'Reason for Visit',
          type: 'long_text',
          required: false,
          order: 3
        }
      ]
    }
  },
  {
    id: 'cafe-restaurant',
    name: 'Café or Restaurant',
    description: 'Opening hours, menu and table requests',
    icon: 'HelpCircle',
    defaults: {
      instructions:
        'You help guests of our café or restaurant. Answer questions about opening hours, location, the menu and allergens, using only what you have been told. If you are not sure, especially about allergens, say so and ask the guest to check with the staff.',
      greetingText: 'Hi! Ask me about our menu or opening hours.',
      mode: 'provider',
      quickSuggestionsMode: 'smart'
    }
  },
  {
    id: 'salon-clinic',
    name: 'Salon or Clinic',
    description: 'Take appointment requests',
    icon: 'CalendarDays',
    defaults: {
      instructions:
        'You take appointment requests for our salon or clinic. Ask for the name, phone number, service wanted and preferred time, one question at a time. Say that the team will confirm the appointment. Do not give medical advice.',
      greetingText: 'Hi! Would you like to request an appointment?',
      mode: 'collector',
      quickSuggestionsMode: 'smart',
      collectionFields: [
        { label: 'Name', type: 'text', required: true, order: 0 },
        { label: 'Phone', type: 'phone', required: true, order: 1 },
        { label: 'Service', type: 'text', required: true, order: 2 },
        { label: 'Preferred time', type: 'text', required: true, order: 3 }
      ]
    }
  },
  {
    id: 'feedback',
    name: 'Customer Feedback',
    description: 'Ask visitors how their experience was',
    icon: 'UserPlus',
    defaults: {
      instructions:
        'You collect feedback from our customers. Ask how their experience was and what we could improve. Be warm, brief and never argue with the feedback.',
      greetingText: 'Hi! How was your experience with us?',
      mode: 'collector',
      quickSuggestionsMode: 'smart',
      collectionFields: [
        { label: 'Feedback', type: 'long_text', required: true, order: 0 },
        { label: 'Email', type: 'email', required: false, order: 1 }
      ]
    }
  }
]

/** Get template defaults with fresh IDs for collection fields */
export function getTemplateDefaults(templateId: string) {
  const template = AGENT_TEMPLATES.find(t => t.id === templateId)
  if (!template) return null

  return {
    instructions: template.defaults.instructions,
    greetingText: template.defaults.greetingText,
    mode: template.defaults.mode,
    quickSuggestionsMode: template.defaults.quickSuggestionsMode,
    collectionFields: template.defaults.collectionFields?.map(f => ({
      ...f,
      id: nanoid()
    }))
  }
}
