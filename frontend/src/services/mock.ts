// ---------------------------------------------------------------------------
// Mock data — used ONLY when the real backend at :4000 is unreachable, so the
// frontend is demo-able on localhost without Docker running. Once the core
// LMS service is up, every request hits the real API instead.
// ---------------------------------------------------------------------------

export const mockCourses = [
  {
    id: 'c-101',
    title: 'Foundations of Machine Learning',
    description:
      'A practical introduction to supervised and unsupervised learning, from linear regression to clustering, with hands-on notebooks.',
    category: 'Data Science',
    difficulty: 'beginner',
    thumbnail_url: null,
    instructor_id: 'u-instructor-1',
    status: 'approved',
  },
  {
    id: 'c-102',
    title: 'Full-Stack Web Development with React & Node',
    description:
      'Build and deploy production web apps: React frontends, Express APIs, PostgreSQL schemas, auth, testing and CI/CD.',
    category: 'Web Development',
    difficulty: 'intermediate',
    thumbnail_url: null,
    instructor_id: 'u-instructor-1',
    status: 'approved',
  },
  {
    id: 'c-103',
    title: 'Cloud Architecture on AWS',
    description:
      'Design scalable, resilient systems on AWS: VPCs, ECS, load balancing, object storage, queues and observability.',
    category: 'Cloud',
    difficulty: 'advanced',
    thumbnail_url: null,
    instructor_id: 'u-instructor-1',
    status: 'approved',
  },
]

export const mockEnrollments = [
  { id: 'e-1', user_id: 'u-student-1', course_id: 'c-101', progress_percent: 34.5, enrolled_at: '2026-12-01T10:00:00Z' },
  { id: 'e-2', user_id: 'u-student-1', course_id: 'c-102', progress_percent: 72, enrolled_at: '2026-12-05T10:00:00Z' },
]

export const mockModulesByCourse: Record<string, any[]> = {
  'c-101': [
    { id: 'm-1', course_id: 'c-101', title: 'Introduction & Setup', order_index: 0 },
    { id: 'm-2', course_id: 'c-101', title: 'Regression', order_index: 1 },
    { id: 'm-3', course_id: 'c-101', title: 'Classification', order_index: 2 },
  ],
  'c-102': [
    { id: 'm-4', course_id: 'c-102', title: 'React fundamentals', order_index: 0 },
    { id: 'm-5', course_id: 'c-102', title: 'Express & PostgreSQL', order_index: 1 },
    { id: 'm-6', course_id: 'c-102', title: 'Deployment', order_index: 2 },
  ],
  'c-103': [
    { id: 'm-7', course_id: 'c-103', title: 'Networking on AWS', order_index: 0 },
    { id: 'm-8', course_id: 'c-103', title: 'Compute: ECS & Lambda', order_index: 1 },
  ],
}

export const mockLecturesByModule: Record<string, any[]> = {
  'm-1': [
    { id: 'l-1', module_id: 'm-1', title: 'What is machine learning?', video_url: null, transcript: '...', duration_seconds: 640, order_index: 0 },
    { id: 'l-2', module_id: 'm-1', title: 'Setting up your environment', video_url: null, transcript: '...', duration_seconds: 512, order_index: 1 },
  ],
  'm-2': [
    { id: 'l-3', module_id: 'm-2', title: 'Linear regression from scratch', video_url: null, transcript: '...', duration_seconds: 1310, order_index: 0 },
    { id: 'l-4', module_id: 'm-2', title: 'Gradient descent intuition', video_url: null, transcript: '...', duration_seconds: 980, order_index: 1 },
  ],
  'm-3': [
    { id: 'l-5', module_id: 'm-3', title: 'Logistic regression', video_url: null, transcript: '...', duration_seconds: 1150, order_index: 0 },
  ],
  'm-4': [
    { id: 'l-6', module_id: 'm-4', title: 'Components & props', video_url: null, transcript: '...', duration_seconds: 720, order_index: 0 },
    { id: 'l-7', module_id: 'm-4', title: 'State & effects', video_url: null, transcript: '...', duration_seconds: 890, order_index: 1 },
  ],
  'm-5': [
    { id: 'l-8', module_id: 'm-5', title: 'REST API design', video_url: null, transcript: '...', duration_seconds: 1020, order_index: 0 },
  ],
  'm-6': [
    { id: 'l-9', module_id: 'm-6', title: 'Docker & CI/CD', video_url: null, transcript: '...', duration_seconds: 1240, order_index: 0 },
  ],
  'm-7': [
    { id: 'l-10', module_id: 'm-7', title: 'VPC deep dive', video_url: null, transcript: '...', duration_seconds: 1500, order_index: 0 },
  ],
  'm-8': [
    { id: 'l-11', module_id: 'm-8', title: 'Running containers with ECS', video_url: null, transcript: '...', duration_seconds: 1395, order_index: 0 },
  ],
}

export const mockChatReply = (question: string) => ({
  id: `msg-${Date.now()}`,
  role: 'assistant' as const,
  content:
    `Here is what the course material says about "${question}":\n\n` +
    `In supervised learning, a model is trained on labelled examples — pairs of inputs and the correct output. ` +
    `The model learns a mapping f(x) → y by minimising a loss function that measures how far its predictions ` +
    `fall from the true labels (Lecture 2.1, "Linear regression from scratch").\n\n` +
    `A good mental model: choose a hypothesis family (linear model, tree, network), choose a loss ` +
    `(mean squared error for regression, cross-entropy for classification), then optimise with gradient descent.\n\n` +
    `This answer is grounded in the uploaded lecture transcripts. In production this text is generated by ` +
    `the AI service over the top-k most similar document chunks for your course.`,
  sources: [
    { source_id: 'l-3', score: 0.91, text: 'Linear regression from scratch' },
    { source_id: 'l-2', score: 0.84, text: 'Setting up your environment' },
  ],
  created_at: new Date().toISOString(),
})
