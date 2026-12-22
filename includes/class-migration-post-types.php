<?php
/**
 * The post types Migrate covers.
 *
 * @package ShowFM
 */

namespace ShowFM;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The one answer to "which post types does Migrate cover". The scan, the count, the
 * single-post check and the swap all ask here, so they cannot drift apart.
 *
 * A scan fixes the list when it starts and stores it with the run. The count, the scan, a
 * resume and the swap of that run read the stored list (`stored()`), so activating or
 * deactivating a plugin part way through cannot shift the numbers or let a swap reach a
 * type the dry run never reviewed.
 */
final class Migration_Post_Types {

	/** What a run covered before the list was stored with it. */
	const BEFORE_STORED = array( 'post', 'page' );

	/**
	 * The post types a new scan covers: public, viewable, with the editor, and never
	 * attachments. Those are the types whose content is shown through `the_content`, which
	 * the swap relies on.
	 *
	 * @return string[]
	 */
	public static function covered(): array {
		$types = array();
		foreach ( get_post_types( array( 'public' => true ), 'objects' ) as $name => $type ) {
			if ( 'attachment' !== $name && is_post_type_viewable( $type ) && post_type_supports( $name, 'editor' ) ) {
				$types[] = $name;
			}
		}
		/**
		 * Filters the post types the Migrate tab and `wp showfm migrate-embeds` scan.
		 *
		 * Remove a type to leave it out, such as a shop's products, or add one the rule
		 * misses. A type that isn't registered is dropped. The list is read when a scan
		 * starts and stored with that run, so a change applies from the next scan.
		 *
		 * @param string[] $types Post type names.
		 */
		$types = apply_filters( 'showfm_migrate_post_types', $types );
		return array_values( array_filter( self::names( $types ), 'post_type_exists' ) );
	}

	/**
	 * The post types a saved run covers, from its pending catalogue record or its state. The
	 * types need not still be registered: the list is fixed for the run.
	 *
	 * @param array<string,mixed> $run Pending record or scan state.
	 * @return string[]
	 */
	public static function stored( array $run ): array {
		return isset( $run['post_types'] ) ? self::names( $run['post_types'] ) : self::BEFORE_STORED;
	}

	/**
	 * One `%s` placeholder per type, for an `IN (…)` list in `$wpdb->prepare()`. The caller
	 * checks the list isn't empty first.
	 *
	 * @param string[] $types Post type names.
	 */
	public static function placeholders( array $types ): string {
		return implode( ',', array_fill( 0, count( $types ), '%s' ) );
	}

	/**
	 * The types' names as WordPress shows them ("Posts", "Pages"), for the Migrate tab. A
	 * type that is no longer registered shows its key.
	 *
	 * @param string[] $types Post type names.
	 * @return string[]
	 */
	public static function labels( array $types ): array {
		$labels = array();
		foreach ( $types as $type ) {
			$object   = get_post_type_object( $type );
			$labels[] = null === $object ? $type : (string) $object->labels->name;
		}
		return $labels;
	}

	/**
	 * Distinct, well-formed post type names from an untrusted list.
	 *
	 * @param mixed $types List from the filter or from stored state.
	 * @return string[]
	 */
	private static function names( $types ): array {
		$names = array();
		foreach ( is_array( $types ) ? $types : array() as $type ) {
			if ( is_string( $type ) && '' !== $type && sanitize_key( $type ) === $type && ! in_array( $type, $names, true ) ) {
				$names[] = $type;
			}
		}
		return $names;
	}
}
