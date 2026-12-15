import GoogleProvider from 'next-auth/providers/google';
import CredentialsProvider from 'next-auth/providers/credentials';

const ADMIN_EMAILS = (process.env.ALLOWED_ADMIN_EMAILS || process.env.STAFF_EMAIL || '')
  .split(',').map(e => e.trim().toLowerCase()).filter(Boolean);

export const authOptions = {
  providers: [
    CredentialsProvider({
      name: 'credentials',
      credentials: {
        email:    { label: 'Email',    type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        const adminToken = process.env.ADMIN_TOKEN;
        if (!adminToken || !ADMIN_EMAILS.length || !credentials?.email || !credentials?.password) return null;
        const emailMatch    = ADMIN_EMAILS.includes(credentials.email.trim().toLowerCase());
        const passwordMatch = credentials.password === adminToken;
        if (emailMatch && passwordMatch) {
          return { id: 'admin', email: credentials.email, name: 'Admin', isAdmin: true };
        }
        return null;
      },
    }),
    GoogleProvider({
      clientId:     process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],
  secret: process.env.NEXTAUTH_SECRET,
  session: { strategy: 'jwt' },
  pages: { signIn: '/admin' },
  callbacks: {
    async jwt({ token, user }) {
      if (user?.isAdmin) token.isAdmin = true;
      else token.isAdmin = ADMIN_EMAILS.includes((token.email || '').toLowerCase());
      return token;
    },
    async session({ session, token }) {
      if (session?.user) {
        session.user.id = token.sub;
        session.user.isAdmin = !!token.isAdmin;
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      if (url.startsWith('/')) return `${baseUrl}${url}`;
      if (url.startsWith(baseUrl)) return url;
      return baseUrl;
    },
  },
};
