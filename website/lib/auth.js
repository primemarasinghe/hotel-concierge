import GoogleProvider from 'next-auth/providers/google';
import CredentialsProvider from 'next-auth/providers/credentials';

const STAFF_EMAIL = (process.env.STAFF_EMAIL || 'primeshmarasingha@gmail.com').trim().toLowerCase();
const ADMIN_EMAILS = [STAFF_EMAIL];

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
        if (!adminToken || !credentials?.email || !credentials?.password) return null;
        const emailMatch    = credentials.email.trim().toLowerCase() === STAFF_EMAIL;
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
