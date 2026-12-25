// Fixture for the one-time qodana-local.sh run (no CI job builds it). It has no
// Maven dependency, so the run needs --allow-no-libraries. The
// self-comparison below is the deliberate, obvious inspection finding
// ('equals()' called on itself); the run is red until it is removed.
class Main {
    static void main(String[] args) {
        String text = "x";
        if (text.equals(text)) {
            System.out.println(text.length() + args.length);
        }
    }
}
