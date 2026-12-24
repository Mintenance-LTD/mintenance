/**
 * Getting Started Category
 * 
 * Help articles for getting started.
 */

import type { Category } from './types';

export const gettingstartedCategory: Category = {
  id: 'getting-started',
  name: 'Getting Started',
  icon: 'rocket',
  color: '#10B981',
  articles: [
    { 
      title: 'How to create an account', 
      content: 'Step-by-step guide to registering as a homeowner or tradesperson on Mintenance.',
      fullContent: `# How to Create an Account

Creating an account on Mintenance is quick and easy. Follow these steps:

## For Homeowners

1. Click the "Sign Up" button on the homepage
2. Select "I'm a Homeowner"
3. Enter your email address and create a secure password
4. Complete your profile with your name and location
5. Verify your email address by clicking the link in your inbox

## For Tradespeople

1. Click the "Sign Up" button on the homepage
2. Select "I'm a Tradesperson"
3. Enter your business email and create a secure password
4. Complete your professional profile including:
   - Business name and description
   - Services you offer
   - Your service area
   - Qualifications and certifications
5. Verify your email address
6. Complete identity verification for enhanced trust

## Next Steps

After creating your account:
- Complete your profile to get better matches
- Add a profile photo
- Set your notification preferences
- Explore the platform features

Need help? Contact our support team at support@mintenance.co.uk`
    },
    { 
      title: 'Setting up your profile', 
      content: 'Complete your profile to get better matches and more opportunities.',
      fullContent: `# Setting Up Your Profile

A complete profile helps you get better matches and build trust on Mintenance.

## Profile Essentials

### For Homeowners
- **Personal Information**: Name, location, and contact details
- **Profile Photo**: Add a clear photo of yourself
- **Property Details**: Information about your property
- **Preferences**: Service preferences and communication style

### For Tradespeople
- **Business Information**: Business name, description, and logo
- **Services**: List all services you offer
- **Service Area**: Define where you're willing to work
- **Qualifications**: Upload certifications and licenses
- **Portfolio**: Showcase your previous work with photos

## Tips for Success

- Use clear, professional photos
- Write a detailed description of your services or needs
- Keep your availability updated
- Respond promptly to messages
- Build your reputation with reviews`
    },
    { 
      title: 'Understanding the platform', 
      content: 'Learn about the features and how to navigate Mintenance effectively.',
      fullContent: `# Understanding the Platform

Mintenance connects homeowners with trusted tradespeople. Here's how it works:

## Key Features

### For Homeowners
- **Post Jobs**: Create detailed job postings
- **Browse Tradespeople**: Discover local professionals
- **Compare Quotes**: Review and compare multiple bids
- **Job payments** are processed by Stripe. Check release conditions on the job.
- **Messaging**: Communicate directly with tradespeople

### For Tradespeople
- **Find Jobs**: Discover projects matching your skills
- **Submit Bids**: Create competitive quotes
- **Build Reputation**: Earn reviews and ratings
- **Manage Calendar**: Schedule and track projects
- **Get Paid**: Secure payment processing

## Navigation Tips

- Use the search bar to find specific features
- Check your dashboard for updates
- Review notifications regularly
- Use filters to narrow down results
- Save favourite tradespeople or jobs`
    },
    { 
      title: 'Verifying your account', 
      content: 'How to complete the verification process for enhanced security and trust.',
      fullContent: `# Verifying Your Account

Account verification enhances security and builds trust on Mintenance.

## Verification Process

### Email Verification
1. Check your inbox for the verification email
2. Click the verification link
3. You'll be redirected back to Mintenance
4. Your email is now verified

### Identity Verification (Tradespeople)
1. Go to your profile settings
2. Click "Verify Identity"
3. Upload a government-issued ID
4. Provide business registration documents (if applicable)
5. Wait for review (usually 24-48 hours)

## Benefits of Verification

- Enhanced trust from other users
- Verified badge on your profile
- Access to premium features
- Priority in search results
- Increased job opportunities

## Troubleshooting

If you don't receive the verification email:
- Check your spam folder
- Verify your email address is correct
- Request a new verification email
- Contact support if issues persist`
    },
  ],
};
