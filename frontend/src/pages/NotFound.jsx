import { Link } from 'react-router-dom';
import useDocumentTitle from '../hooks/useDocumentTitle';

export default function NotFound() {
  useDocumentTitle('Page not found');
  return (
    <div className="page text-center">
      <h1 className="text-4xl">Page not found</h1>
      <p className="mt-3 text-stone-600">The page you are looking for does not exist or has moved.</p>
      <Link to="/" className="btn btn-primary mt-6">Back to home</Link>
    </div>
  );
}
