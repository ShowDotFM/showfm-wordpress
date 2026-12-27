import { Button } from '@wordpress/components';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import FocusableButton from '../../src/admin/focusable-button';

// The eight buttons that are turned off while a request runs, with the props each is given.
const SAVE = {
	variant: 'primary',
	isBusy: true,
	__next40pxDefaultSize: true,
};
const BUTTONS = [
	[ 'Display tab, "Save changes"', { ...SAVE, children: 'Save changes' } ],
	[ 'Publishing tab, "Save changes"', { ...SAVE, children: 'Save changes' } ],
	[
		'Disconnect dialog, "Disconnect"',
		{ ...SAVE, isDestructive: true, children: 'Disconnect' },
	],
	[ 'Migrate tab, "Scan posts"', { ...SAVE, children: 'Scan posts' } ],
	[
		'Migrate tab, "Stop scanning"',
		{ ...SAVE, variant: 'secondary', children: 'Stop scanning' },
	],
	[
		'Migrate tab, "Show more"',
		{ variant: 'link', children: 'Show 50 more' },
	],
	[ 'Migrate tab, the swap button', { ...SAVE, children: 'Swap 32 embeds' } ],
	[
		'Migrate tab, "Undo"',
		{
			variant: 'secondary',
			size: 'compact',
			'aria-label': 'Undo the change to “Post 41”',
			isBusy: true,
			children: 'Undo',
		},
	],
];

/**
 * The markup an element is drawn as.
 *
 * @param {Object} element The element.
 * @return {string} Its markup.
 */
function markup( element ) {
	const { container, unmount } = render( element );
	const html = container.innerHTML;
	unmount();
	return html;
}

describe( 'FocusableButton', () => {
	it.each( BUTTONS )(
		'%s: is drawn as WordPress’s own Button draws a button that is off and stays focusable, and as it draws one that is on',
		( _, props ) => {
			const press = () => {};
			expect(
				markup(
					<FocusableButton { ...props } disabled onClick={ press } />
				)
			).toBe(
				markup(
					<Button
						{ ...props }
						disabled
						accessibleWhenDisabled
						onClick={ press }
					/>
				)
			);
			expect(
				markup(
					<FocusableButton
						{ ...props }
						isBusy={ false }
						disabled={ false }
						onClick={ press }
					/>
				)
			).toBe(
				markup(
					<Button
						{ ...props }
						isBusy={ false }
						disabled={ false }
						accessibleWhenDisabled
						onClick={ press }
					/>
				)
			);
		}
	);

	it( 'is never disabled: while off it says so, keeps focus, and a press by Enter, Space or the pointer does nothing', async () => {
		const onClick = vi.fn();
		render(
			<FocusableButton disabled onClick={ onClick }>
				Save changes
			</FocusableButton>
		);
		const button = screen.getByRole( 'button', { name: 'Save changes' } );
		expect( button ).not.toHaveAttribute( 'disabled' );
		expect( button ).toHaveAttribute( 'aria-disabled', 'true' );

		button.focus();
		await userEvent.keyboard( '{Enter}' );
		await userEvent.keyboard( ' ' );
		await userEvent.click( button );

		expect( onClick ).not.toHaveBeenCalled();
		expect( button ).toHaveFocus();
	} );

	it( 'is pressed as any button while it is on', async () => {
		const onClick = vi.fn();
		render(
			<FocusableButton disabled={ false } onClick={ onClick }>
				Save changes
			</FocusableButton>
		);
		const button = screen.getByRole( 'button', { name: 'Save changes' } );
		expect( button ).not.toHaveAttribute( 'aria-disabled' );

		button.focus();
		await userEvent.keyboard( '{Enter}' );
		await userEvent.keyboard( ' ' );
		await userEvent.click( button );

		expect( onClick ).toHaveBeenCalledTimes( 3 );
	} );

	it( 'does not send its form while off', async () => {
		const onSubmit = vi.fn( ( event ) => event.preventDefault() );
		render(
			<form onSubmit={ onSubmit }>
				<FocusableButton type="submit" disabled>
					Save changes
				</FocusableButton>
			</form>
		);

		await userEvent.click(
			screen.getByRole( 'button', { name: 'Save changes' } )
		);

		expect( onSubmit ).not.toHaveBeenCalled();
	} );
} );
