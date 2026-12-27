/**
 * A button that keeps its place in the tab order, and keyboard focus, while it is off.
 *
 * A browser takes focus from a button that gets the `disabled` attribute, so a button that
 * its own press turns off would drop focus to the page. WordPress's Button can stay
 * focusable while off, but the prop that asks for it has one name from WordPress 6.7 on
 * (`accessibleWhenDisabled`) and another in WordPress 6.6, which does not know the newer
 * one. This button is turned off the way WordPress's Button does it itself, whatever the
 * version: it is never `disabled`, it has `aria-disabled` while off, and a press does
 * nothing then. WordPress draws a button with `aria-disabled` as one that is off.
 */
import { Button } from '@wordpress/components';

/**
 * Swallows a press on a button that is off.
 *
 * @param {Event} event The press.
 */
function ignore( event ) {
	event.stopPropagation();
	event.preventDefault();
}

/**
 * @param {Object}  props          Button props.
 * @param {boolean} props.disabled Whether the button is off.
 */
export default function FocusableButton( { disabled, ...props } ) {
	if ( ! disabled ) {
		return <Button { ...props } />;
	}
	// `aria-disabled` comes first, where WordPress's Button puts it itself.
	return (
		<Button
			aria-disabled
			{ ...props }
			onMouseDown={ ignore }
			onClick={ ignore }
		/>
	);
}
