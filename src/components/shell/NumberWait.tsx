/**
 * Holds the place of a number that is still loading: three blocks lighting up
 * in turn, in the number's own size and colour. Never a digit, which would
 * read as the real value.
 */
export default function NumberWait() {
  return (
    <span className="num-wait" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
