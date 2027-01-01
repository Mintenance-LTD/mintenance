/**
 * For Tradespeople Category
 * Help articles specifically for tradespeople and contractors
 */

import type { Category } from './types';
import { PAYMENT_RELEASE_TIMING } from '@/lib/marketing/public-journey';

export const tradespeopleCategory: Category = {
  id: 'tradespeople',
  name: 'For Tradespeople',
  icon: 'hammer',
  color: '#F97316',
  articles: [
    { 
      title: 'Finding jobs near you', 
      content: 'How to discover local projects that match your skills.',
      fullContent: `# Finding Jobs Near You

Discover local jobs that match your skills and availability.

## Job Discovery

### Browse Jobs
- View all available jobs
- Filter by category
- Search by location
- Sort by date or budget
- Save favorites

### Job Alerts
- Set up job alerts
- Get notified of new jobs
- Match your preferences
- Never miss opportunities
- Customize alerts

## Finding the Right Jobs

### Filters
- **Category**: Your service areas
- **Location**: Your service radius
- **Budget**: Price range
- **Timeline**: When work starts
- **Type**: One-time or recurring

### Tips
- Check daily for new jobs
- Respond quickly to inquiries
- Review job details carefully
- Ask questions if unclear
- Submit competitive bids

## Job Details

- Read full description
- Review photos
- Check location
- Understand timeline
- Assess budget

## Submitting Bids

- Create detailed quotes
- Include all costs
- Set realistic timeline
- Highlight your expertise
- Stand out from competition`
    },
    { 
      title: 'Submitting competitive bids', 
      content: 'Tips for creating winning proposals.',
      fullContent: `# Submitting Competitive Bids

Well-crafted bids help you win more jobs and grow your business.

## Bid Components

### Essential Elements
- **Price**: Competitive and fair
- **Timeline**: Realistic schedule
- **Description**: Clear explanation
- **Materials**: What's included
- **Warranty**: Guarantee offered

### Stand Out
- Professional presentation
- Detailed breakdown
- Clear communication
- Relevant experience
- Strong portfolio

## Pricing Strategy

- Research market rates
- Factor in all costs
- Consider competition
- Value your expertise
- Be competitive but fair

## Writing Effective Bids

### Structure
- Brief introduction
- Understanding of project
- Your approach
- Timeline and milestones
- Price breakdown

### Tips
- Be specific
- Show expertise
- Address concerns
- Highlight experience
- Be professional

## Follow-Up

- Respond to questions
- Provide additional info
- Show interest
- Be available
- Build rapport`
    },
    { 
      title: 'Building your reputation', 
      content: 'Strategies for earning positive reviews and growing your business.',
      fullContent: `# Building Your Reputation

A strong reputation helps you win more jobs and grow your business.

## Reputation Factors

### Key Elements
- **Reviews**: Customer feedback
- **Ratings**: Star ratings
- **Response Rate**: How quickly you respond
- **Completion Rate**: Jobs completed
- **Verification**: Verified badges

## Earning Reviews

### Provide Great Service
- Do quality work
- Communicate well
- Be professional
- Meet deadlines
- Exceed expectations

### Request Reviews
- Ask satisfied customers
- Make it easy to review
- Follow up after completion
- Thank reviewers
- Respond to reviews

## Managing Reviews

- Respond to all reviews
- Thank positive reviewers
- Address concerns professionally
- Learn from feedback
- Improve continuously

## Building Trust

- Complete your profile
- Get verified
- Showcase your work
- Share qualifications
- Be transparent

## Growth Tips

- Focus on quality
- Build relationships
- Ask for referrals
- Maintain consistency
- Keep improving`
    },
    { 
      title: 'Managing your calendar', 
      content: 'How to update availability and schedule projects.',
      fullContent: `# Managing Your Calendar

Effective calendar management helps you balance workload and availability.

## Setting Availability

1. Go to Calendar settings
2. Set working hours
3. Block unavailable dates
4. Set service areas
5. Save preferences

## Calendar Features

- **Availability**: Show when you're free
- **Bookings**: View scheduled jobs
- **Block Dates**: Mark unavailable
- **Recurring**: Set regular availability
- **Sync**: Connect external calendars

## Scheduling Jobs

- Accept jobs that fit schedule
- Block time for accepted jobs
- Set realistic timelines
- Allow buffer time
- Update as needed

## Tips

- Keep calendar updated
- Block time realistically
- Allow for travel time
- Factor in preparation
- Plan for contingencies

## Best Practices

- Update availability regularly
- Respond to booking requests quickly
- Confirm dates with customers
- Set reminders
- Manage time effectively`
    },
    { 
      title: 'Receiving payments', 
      content: 'Understanding the payout process and timeline.',
      fullContent: `# Receiving Payments

Complete Stripe Connect onboarding and check that your bank details are up to date. Before starting, make sure the job shows that the customer has funded the agreed payment.

## From completion to payout

1. Submit the work and supporting photos for review.
2. Follow the approval status and any outstanding checks in the job record.
3. Check your Stripe payout status separately after the transfer.

${PAYMENT_RELEASE_TIMING}

If a payment is delayed, check for a dispute or a request for more information. Contact support with the job reference if you need help.`,
    },
  ],
};
