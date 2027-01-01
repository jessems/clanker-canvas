/** What the feedback form posts to `/api/feedback`. */
export interface FeedbackRequest {
  message: string;
  /** Empty when the person doesn't want a reply. */
  email: string;
  /** A JPEG in base64. */
  screenshot?: string;
  page: 'home' | 'board';
  /** Window size, such as `390 × 844`. */
  screen: string;
}

export const MAX_FEEDBACK_LENGTH = 5000;
export const MAX_SCREENSHOT_LENGTH = 8_000_000;
