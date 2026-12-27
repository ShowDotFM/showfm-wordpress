/**
 * The components package as WordPress 6.6 has it, as far as turning a Button off goes. Its
 * Button does not know `accessibleWhenDisabled`, which came with WordPress 6.7: a button
 * with `disabled` stays focusable there only for the older `__experimentalIsFocusable`.
 */
import { createElement, forwardRef } from '@wordpress/element';

/**
 * @param {Object} actual The components package the tests have.
 * @return {Object} The same package with a Button that turns off as WordPress 6.6's does.
 */
export function components( actual ) {
	const Button = forwardRef( function ButtonOfWordPress66( props, ref ) {
		const known = { ...props, ref };
		known.accessibleWhenDisabled = props.__experimentalIsFocusable;
		delete known.__experimentalIsFocusable;
		return createElement( actual.Button, known );
	} );
	return { ...actual, Button };
}
