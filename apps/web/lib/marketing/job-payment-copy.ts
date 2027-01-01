// Plain-language guide to section 5 of the customer terms. A job payment,
// transfer to the contractor and bank payout are separate events.
export const JOB_PAYMENT_PROCESS =
  'Stripe processes job payments. Mintenance checks the release conditions on the job before requesting a transfer to the contractor. Stripe does not provide an escrow service.';

export const JOB_PAYMENT_REVIEW =
  'Check the completed work against your agreement and raise concerns through the job promptly. Where automatic approval is enabled, check the review deadline shown on the job.';
