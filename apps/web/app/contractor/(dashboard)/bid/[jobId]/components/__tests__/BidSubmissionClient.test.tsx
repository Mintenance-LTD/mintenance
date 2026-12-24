import { fireEvent, render, screen } from '@testing-library/react';
import { BidSubmissionClient } from '../BidSubmissionClient';

const mockJob = {
  id: 'job-1',
  title: 'Kitchen Plumbing Repair',
  description: 'Fix leaking pipe under kitchen sink',
  budget: '50000',
  location: 'London, UK',
  category: 'Plumbing',
  createdAt: '2026-01-15T10:00:00Z',
  homeowner: {
    first_name: 'John',
    last_name: 'Smith',
    email: 'john@example.com',
  },
};

describe('BidSubmissionClient', () => {
  it('starts with an empty amount and proposal', () => {
    render(<BidSubmissionClient job={mockJob} />);
    expect(screen.getByRole('spinbutton')).toHaveValue(null);
    expect(screen.getByRole('textbox')).toHaveValue('');
  });

  it('displays the selected job information', () => {
    render(<BidSubmissionClient job={mockJob} />);
    expect(screen.getByText(mockJob.title)).toBeInTheDocument();
  });

  it('requires a proposal and amount before sending a bid', () => {
    render(<BidSubmissionClient job={mockJob} />);
    fireEvent.click(screen.getByRole('button', { name: 'Submit bid' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Please add a bid amount and short proposal.'
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
