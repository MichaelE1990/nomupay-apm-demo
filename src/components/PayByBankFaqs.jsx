'use client'

import { Disclosure, DisclosureButton, DisclosurePanel } from '@headlessui/react'

import { PILL_BUTTON } from '@/components/openBanking'
import { SUPPORT_EMAIL } from '@/lib/openBanking'

// Common questions, adapted for merchants from Token.io's sample FAQs (the account and
// registration one left out)
const FAQS = [
  {
    q: 'What is Pay by Bank?',
    a: 'Pay by Bank lets your shoppers pay straight from their bank account. They don’t enter card details or create an account: they select their bank, confirm the payment in their banking app, and they’re done.',
  },
  {
    q: 'Is it safe for my shoppers?',
    a: 'Yes. The shopper’s own bank authenticates every payment, with the same security they use for mobile or online banking, such as Face ID or a fingerprint. Their card numbers and bank account details are never shared.',
  },
  {
    q: 'Which banks are supported?',
    a: 'Nearly all major UK and European banks. Shoppers find theirs in the list when they choose Pay by Bank at checkout.',
  },
  {
    q: 'Why offer Pay by Bank as well as cards?',
    a: 'It’s a fast, secure alternative. Shoppers don’t type in card details, there’s no risk of card fraud, and most payments confirm within a minute or two. It suits larger purchases, and shoppers who’d rather not share card details online.',
  },
]

function ChevronDownIcon(props) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <path d="m4 6 4 4 4-4" />
    </svg>
  )
}

// The FAQ chapter: a short intro and a contact button on the left, the questions as toggles on the right
export function PayByBankFaqs() {
  return (
    <div className="not-prose my-8 grid grid-cols-1 gap-x-16 gap-y-8 lg:grid-cols-5 xl:max-w-none">
      <div className="lg:col-span-2">
        <p className="text-sm/7 text-zinc-700 dark:text-zinc-400">
          Answers to common questions about Pay by Bank. Can’t find what you’re looking for? Our team is happy to help.
        </p>
        <a href={`mailto:${SUPPORT_EMAIL}`} className={PILL_BUTTON + ' mt-4'}>
          Contact us
        </a>
      </div>
      <div className="divide-y divide-zinc-900/7.5 border-y border-zinc-900/7.5 lg:col-span-3 dark:divide-white/10 dark:border-white/10">
        {FAQS.map((f) => (
          <Disclosure key={f.q} as="div">
            <DisclosureButton className="group flex w-full items-center justify-between gap-6 py-4 text-left text-sm font-medium text-zinc-900 dark:text-white">
              {f.q}
              <ChevronDownIcon className="size-4 flex-none text-zinc-400 transition group-data-open:rotate-180 dark:text-zinc-500" />
            </DisclosureButton>
            <DisclosurePanel className="pr-10 pb-5 text-sm/6 text-zinc-600 dark:text-zinc-400">{f.a}</DisclosurePanel>
          </Disclosure>
        ))}
      </div>
    </div>
  )
}
